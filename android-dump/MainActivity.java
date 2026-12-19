package dev.dumpapp.mobile;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.*;
import android.content.pm.PackageManager;
import android.provider.Settings;
import android.net.Uri;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.widget.FrameLayout;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import java.util.*;
import org.json.JSONArray;

public final class MainActivity extends Activity {
    private static final String HOME = "https://dump-app.pages.dev/";
    private static final String OPENING_HASH = "#dump-native-opening";
    private static final int FILES = 1, FOLDER = 2, CAMERA = 3;
    private PermissionRequest cameraRequest;
    private WebView web;
    private ValueCallback<Uri[]> pending;
    private PhotoPicker picker;
    private SharedPreferences history;
    private LaunchOpening opening;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        history = getSharedPreferences("photos", MODE_PRIVATE);
        int background = getColor(R.color.launch_background);
        web = new WebView(this);
        web.setBackgroundColor(background);
        // WebView ignores its own padding when drawing page content, so inset a parent instead.
        // Android 15 forces edge-to-edge, and adjustResize no longer shrinks the window for the keyboard.
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(background);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        Intent launch = getIntent();
        // A fresh launcher task has no saved state; resuming an existing task or a login does not replay this.
        if (state == null && isTaskRoot() && launch != null && Intent.ACTION_MAIN.equals(launch.getAction())
                && launch.hasCategory(Intent.CATEGORY_LAUNCHER) && ValueAnimator.areAnimatorsEnabled()) {
            opening = new LaunchOpening(this, () -> {
                opening = null;
                releaseWebOpening();
            });
            root.addView(opening, new FrameLayout.LayoutParams(-1, -1));
            if (Build.VERSION.SDK_INT >= 31) {
                getSplashScreen().setOnExitAnimationListener(splash -> {
                    splash.remove();
                    if (opening != null) opening.start();
                });
            }
        }
        setContentView(root);
        getWindow().setStatusBarColor(background);
        getWindow().setNavigationBarColor(background);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets ime = insets.getInsets(WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            } else {
                v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return WindowInsets.CONSUMED;
        });
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setUserAgentString(settings.getUserAgentString() + " DumpAndroid/2");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageCommitVisible(WebView view, String url) {
                // Retry the handoff if the animation ended before WebView committed the document.
                if (url.startsWith(HOME)) releaseWebOpening();
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                if (!req.isForMainFrame()) return false;
                Uri uri = req.getUrl();
                if (uri.toString().startsWith(HOME) && !uri.getPath().endsWith(".apk")) return false;
                openExternal(uri);
                return true;
            }
        });
        web.setDownloadListener((url, agent, disposition, mime, length) -> openExternal(Uri.parse(url)));
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (pending != null || !trusted()) return false;
                pending = callback;
                if (Arrays.asList(params.getAcceptTypes()).contains("application/x-dump-folder")) {
                    String folder = history.getString("tree", null);
                    if (folder == null) chooseFolder();
                    else showFolder(Uri.parse(folder));
                } else openFiles(params.createIntent(), params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                return true;
            }

            @Override public void onPermissionRequest(PermissionRequest request) {
                String[] wanted = request.getResources();
                boolean cameraOnly = wanted.length == 1
                        && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(wanted[0]);
                if (!cameraOnly || !request.getOrigin().toString().startsWith(HOME) || !trusted()) {
                    request.deny();
                    return;
                }
                if (checkSelfPermission(android.Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(wanted);
                    return;
                }
                if (cameraRequest != null) cameraRequest.deny();
                cameraRequest = request;
                requestPermissions(new String[] { android.Manifest.permission.CAMERA }, CAMERA);
            }

            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (request == cameraRequest) cameraRequest = null;
            }

            // Only accept opaque IDs, never filesystem paths or commands from page scripts.
            @Override public boolean onJsPrompt(WebView view, String url, String message,
                                                String value, JsPromptResult result) {
                if (!"DUMP:photosSaved".equals(message) || !url.startsWith(HOME) || !trusted()) return false;
                SharedPreferences.Editor edit = history.edit();
                for (String id : value.split(",")) {
                    if (id.matches("[0-9a-f]{64}")) edit.putBoolean(id, true);
                }
                edit.apply();
                result.confirm("");
                return true;
            }
        });
        if (!handleLogin(launch)) web.loadUrl(HOME + (opening == null ? "" : OPENING_HASH));
    }

    private void releaseWebOpening() {
        if (opening != null || !trusted()) return;
        // Clear this launch-only marker and unblock the web effect. The fragment doesn't change
        // the HTTP request or the offline cache key, and will not persist across reloads.
        web.evaluateJavascript("if (location.hash === '" + OPENING_HASH + "') {"
                + "history.replaceState(history.state,'',location.pathname+location.search);"
                + "window.dispatchEvent(new Event('dump:native-opening-end'));}", null);
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != CAMERA || cameraRequest == null) return;
        PermissionRequest request = cameraRequest;
        cameraRequest = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED && trusted()) {
            request.grant(request.getResources());
            return;
        }
        request.deny();
        // After "don't ask again" Android denies instantly without UI, so explain every time.
        if (!shouldShowRequestPermissionRationale(android.Manifest.permission.CAMERA)) {
            new AlertDialog.Builder(this)
                    .setTitle("カメラの許可が必要です")
                    .setMessage("QRコードを読み取るには、DUMPのカメラ権限を許可してください。\n\n設定 → 権限 → カメラ →「アプリの使用中のみ許可」")
                    .setPositiveButton("設定を開く", (d, w) -> {
                        try {
                            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                    Uri.fromParts("package", getPackageName(), null)));
                        } catch (ActivityNotFoundException e) { toast("設定画面を開けません"); }
                    })
                    .setNegativeButton("閉じる", null)
                    .show();
        } else {
            toast("カメラが許可されなかったため、QRコードを読み取れません");
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (handleLogin(intent) && opening != null) opening.dismiss();
    }

    // Only pass the one-time PKCE code to the original WebView origin.
    // Supabase JS completes the exchange using the verifier stored before opening Chrome.
    private boolean handleLogin(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return false;
        Uri uri = intent.getData();
        if (uri == null || !"https".equals(uri.getScheme())
                || !"dump-app.pages.dev".equals(uri.getEncodedAuthority())
                || !"/android-login".equals(uri.getEncodedPath())) return false;
        setIntent(new Intent(this, MainActivity.class));
        String code = uri.getQueryParameter("code");
        if (code == null || !code.matches("[a-zA-Z0-9_-]{16,256}")) {
            toast("ログインを完了できませんでした。もう一度お試しください。");
            return false;
        }
        web.loadUrl(HOME + "?code=" + Uri.encode(code));
        return true;
    }

    private boolean trusted() {
        return web.getUrl() != null && web.getUrl().startsWith(HOME);
    }

    private void openExternal(Uri uri) {
        if (!"https".equals(uri.getScheme())) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
        catch (ActivityNotFoundException e) { toast("ブラウザが見つかりません"); }
    }

    void toast(String text) { Toast.makeText(this, text, Toast.LENGTH_LONG).show(); }

    void chooseFolder() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        launch(intent, FOLDER);
    }

    void openFiles(Intent intent, boolean multiple) {
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        launch(intent, FILES);
    }

    private void launch(Intent intent, int code) {
        try { startActivityForResult(intent, code); }
        catch (ActivityNotFoundException | SecurityException e) {
            toast("ファイル選択画面を開けません");
            complete(null);
        }
    }

    private void showFolder(Uri tree) {
        picker = new PhotoPicker(this, history, tree);
        picker.show();
    }

    @Override protected void onActivityResult(int code, int status, Intent data) {
        super.onActivityResult(code, status, data);
        if (pending == null) return;
        if (status != RESULT_OK || data == null || !trusted()) { complete(null); return; }
        if (code == FOLDER && data.getData() != null) {
            Uri tree = data.getData();
            ContentResolver resolver = getContentResolver();
            try {
                resolver.takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                String old = history.getString("tree", null);
                history.edit().putString("tree", tree.toString()).apply();
                if (old != null && !old.equals(tree.toString()))
                    resolver.releasePersistableUriPermission(Uri.parse(old), Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (SecurityException ignored) { /* Some providers offer a one-time grant only. */ }
            showFolder(tree);
        } else {
            Uri[] files = WebChromeClient.FileChooserParams.parseResult(status, data);
            if (files != null) for (Uri file : files) {
                if (!ContentResolver.SCHEME_CONTENT.equals(file.getScheme())) { complete(null); return; }
            }
            complete(files);
        }
    }

    void selected(Uri[] files, JSONArray ids) {
        if (!trusted()) { complete(null); return; }
        web.evaluateJavascript("window.dumpFolderSelection=" + ids + ";void 0", unused -> complete(files));
    }

    void complete(Uri[] files) {
        ValueCallback<Uri[]> callback = pending;
        pending = null;
        if (callback != null) callback.onReceiveValue(trusted() ? files : null);
    }

    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        // Keep Back consistent across Android versions: leaving the root just backgrounds the task.
        else if (!moveTaskToBack(false)) super.onBackPressed();
    }

    @Override protected void onStop() {
        if (opening != null) opening.dismiss();
        super.onStop();
    }

    @Override protected void onDestroy() {
        if (picker != null) picker.dismiss();
        complete(null);
        web.destroy();
        super.onDestroy();
    }
}
