package dev.dumpapp.mobile;

import android.app.Activity;
import android.content.*;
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
    private static final int FILES = 1, FOLDER = 2;
    private WebView web;
    private ValueCallback<Uri[]> pending;
    private PhotoPicker picker;
    private SharedPreferences history;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        history = getSharedPreferences("photos", MODE_PRIVATE);
        web = new WebView(this);
        // WebView ignores its own padding when drawing page content, so inset a parent instead.
        // Android 15 forces edge-to-edge, and adjustResize no longer shrinks the window for the keyboard.
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xff0b0e14);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        getWindow().setStatusBarColor(0xff0b0e14);
        getWindow().setNavigationBarColor(0xff0b0e14);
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
        if (!handleLogin(getIntent())) web.loadUrl(HOME);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleLogin(intent);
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
        catch (ActivityNotFoundException e) {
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
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (picker != null) picker.dismiss();
        complete(null);
        web.destroy();
        super.onDestroy();
    }
}
