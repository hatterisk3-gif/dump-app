package dev.dumpapp.mobile;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.app.PendingIntent;
import android.content.*;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.provider.Settings;
import android.net.Uri;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import android.widget.FrameLayout;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HOME = "https://dump-app.pages.dev/";
    private static final String OPENING_HASH = "#dump-native-opening";
    private static final String ACTION_INSTALL_RESULT = "dev.dumpapp.mobile.ACTION_INSTALL_RESULT";
    private static final int FILES = 1, FOLDER = 2, MEDIA_PERMISSION = 3, INSTALL_PERMISSION = 4, LOCATION_PERMISSION = 5;
    private static final int SHARE_IMAGE_MAX = 6;
    private static final int SHARE_IMAGE_MAX_BYTES = 20 * 1024 * 1024;
    private PermissionRequest mediaRequest;
    private String geoOrigin;
    private GeolocationPermissions.Callback geoCallback;
    private boolean lastReportedLocationGranted;
    private final ExecutorService nativeExecutor = Executors.newSingleThreadExecutor();
    private long lastSeenVoiceCommitAt = 0L;
    private long lastAutoSyncAttemptAt = 0L;
    private WebView web;
    private ValueCallback<Uri[]> pending;
    private PhotoPicker picker;
    private SharedPreferences history;
    private LaunchOpening opening;
    private long activeDownloadId = -1L;
    private long pendingInstallDownloadId = -1L;
    private boolean resumed;
    private boolean downloadReceiverRegistered;
    private final Object shareLock = new Object();
    private String pendingShareJson = null;
    private final List<File> pendingShareFiles = new ArrayList<>();
    private final List<String> pendingShareMimes = new ArrayList<>();
    private final BroadcastReceiver downloadReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
            if (id == -1L || id != activeDownloadId) return;
            activeDownloadId = -1L;
            DownloadManager dm = getSystemService(DownloadManager.class);
            if (dm == null) return;
            int status = -1;
            try (Cursor cursor = dm.query(new DownloadManager.Query().setFilterById(id))) {
                if (cursor != null && cursor.moveToFirst()) {
                    int idx = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
                    if (idx >= 0) status = cursor.getInt(idx);
                }
            }
            if (status != DownloadManager.STATUS_SUCCESSFUL) {
                toast("APKのダウンロードに失敗しました");
                return;
            }
            if (resumed && !isFinishing() && !isDestroyed()) {
                startInstall(id);
            }
        }
    };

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
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        lastReportedLocationGranted = hasLocationPermission();
        String apkUa = "";
        try {
            android.content.pm.PackageInfo pkg = getPackageManager().getPackageInfo(getPackageName(), 0);
            long vCode = pkg.getLongVersionCode();
            String vName = pkg.versionName != null ? pkg.versionName.replaceAll("[^0-9A-Za-z._-]", "") : "";
            apkUa = " DumpApk/" + vCode + (vName.isEmpty() ? "" : "/" + vName);
        } catch (Exception ignored) { }
        settings.setUserAgentString(settings.getUserAgentString() + " DumpAndroid/2 DumpNative/1" + apkUa);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageCommitVisible(WebView view, String url) {
                // Retry the handoff if the animation ended before WebView committed the document.
                if (url.startsWith(HOME)) releaseWebOpening();
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (url != null && url.startsWith(HOME)) deliverShareToWeb();
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                WebResourceResponse shared = serveShareImage(req == null ? null : req.getUrl());
                if (shared != null) return shared;
                return super.shouldInterceptRequest(view, req);
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                if (!req.isForMainFrame()) return false;
                Uri uri = req.getUrl();
                if (isAllowedApk(uri)) {
                    downloadApk(uri);
                    return true;
                }
                String path = uri.getPath();
                if (uri.toString().startsWith(HOME) && (path == null || !path.endsWith(".apk"))) return false;
                openExternal(uri);
                return true;
            }
        });
        web.setDownloadListener((url, agent, disposition, mime, length) -> {
            Uri uri = Uri.parse(url);
            if (isAllowedApk(uri)) downloadApk(uri);
            else openExternal(uri);
        });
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
                if (!request.getOrigin().toString().startsWith(HOME) || !trusted() || wanted.length == 0) {
                    request.deny();
                    return;
                }
                List<String> permsToRequest = new ArrayList<>();
                for (String res : wanted) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                        if (checkSelfPermission(android.Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                            permsToRequest.add(android.Manifest.permission.CAMERA);
                        }
                    } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                        if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                            permsToRequest.add(android.Manifest.permission.RECORD_AUDIO);
                        }
                    } else {
                        request.deny();
                        return;
                    }
                }
                if (permsToRequest.isEmpty()) {
                    request.grant(wanted);
                    return;
                }
                if (mediaRequest != null) mediaRequest.deny();
                mediaRequest = request;
                requestPermissions(permsToRequest.toArray(new String[0]), MEDIA_PERMISSION);
            }

            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (request == mediaRequest) mediaRequest = null;
            }

            @Override public void onGeolocationPermissionsShowPrompt(String origin,
                                                                     GeolocationPermissions.Callback callback) {
                if (callback == null) return;
                if (!isTrustedOrigin(origin) || !trusted()) {
                    callback.invoke(origin, false, false);
                    return;
                }
                if (hasLocationPermission()) {
                    callback.invoke(origin, true, false);
                    return;
                }
                if (geoCallback != null) {
                    try { geoCallback.invoke(geoOrigin, false, false); } catch (Exception ignored) { }
                    geoCallback = null;
                    geoOrigin = null;
                }
                geoOrigin = origin;
                geoCallback = callback;
                requestPermissions(new String[] {
                        android.Manifest.permission.ACCESS_COARSE_LOCATION,
                        android.Manifest.permission.ACCESS_FINE_LOCATION
                }, LOCATION_PERMISSION);
            }

            @Override public void onGeolocationPermissionsHidePrompt() {
                // Keep geoCallback alive while Android's permission dialog is showing;
                // cleanup happens in onRequestPermissionsResult or onDestroy.
            }

            // Only accept opaque IDs or structured native bridge commands from the trusted origin.
            @Override public boolean onJsPrompt(WebView view, String url, String message,
                                                String value, JsPromptResult result) {
                if (!url.startsWith(HOME) || !trusted()) return false;
                if ("DUMP:takeShareMeta".equals(message)) {
                    result.confirm(takeShareMeta());
                    return true;
                }
                if ("DUMP:shareConsumed".equals(message)) {
                    clearPendingShare(false);
                    result.confirm("");
                    return true;
                }
                if ("DUMP:photosSaved".equals(message)) {
                    SharedPreferences.Editor edit = history.edit();
                    for (String id : (value == null ? "" : value).split(",")) {
                        if (id.matches("[0-9a-f]{64}")) edit.putBoolean(id, true);
                    }
                    edit.apply();
                    result.confirm("");
                    return true;
                }
                if ("DUMP:sleepConfig".equals(message)) {
                    try {
                        JSONObject json = new JSONObject(value == null ? "{}" : value);
                        if (json.has("token") && !json.isNull("token")) {
                            String tok = json.optString("token", "").trim();
                            if (!tok.isEmpty()) SleepPrefs.setToken(MainActivity.this, tok);
                        }
                        if (json.has("endpoint") && !json.isNull("endpoint")) {
                            String ep = json.optString("endpoint", "").trim();
                            if (!ep.isEmpty()) SleepPrefs.setEndpointUrl(MainActivity.this, ep);
                        }
                        if (json.has("minAutoMinutes") && !json.isNull("minAutoMinutes")) {
                            SleepPrefs.setMinSleepMinutes(MainActivity.this, json.optInt("minAutoMinutes", 120));
                        }
                        if (json.has("mergeGapMinutes") && !json.isNull("mergeGapMinutes")) {
                            SleepPrefs.setMergeGapMinutes(MainActivity.this, json.optInt("mergeGapMinutes", 30));
                        }
                        if (json.has("startDelayMinutes") && !json.isNull("startDelayMinutes")) {
                            SleepPrefs.setStartDelayMinutes(MainActivity.this, json.optInt("startDelayMinutes", 0));
                        }
                        SleepSyncManager.scheduleOrCancelPeriodicWork(MainActivity.this);
                        long now = System.currentTimeMillis();
                        if (SleepUsageDetector.hasUsageStatsPermission(MainActivity.this)
                                && !SleepPrefs.getToken(MainActivity.this).isEmpty()
                                && now - lastAutoSyncAttemptAt > 15L * 60_000L) {
                            lastAutoSyncAttemptAt = now;
                            nativeExecutor.execute(() -> {
                                SleepSyncManager.SyncSummary summary =
                                        SleepSyncManager.syncNow(getApplicationContext(), true);
                                if (summary.sentCount > 0) {
                                    dispatchNativeSleepSync(summary);
                                }
                            });
                        }
                    } catch (Exception ignored) {
                    }
                    result.confirm(SleepSyncManager.buildStatusJson(MainActivity.this).toString());
                    return true;
                }
                if ("DUMP:sleepStatus".equals(message)) {
                    result.confirm(SleepSyncManager.buildStatusJson(MainActivity.this).toString());
                    return true;
                }
                if ("DUMP:sleepSetAutoSync".equals(message)) {
                    boolean enabled = "1".equals(value);
                    SleepPrefs.setAutoSyncEnabled(MainActivity.this, enabled);
                    SleepSyncManager.scheduleOrCancelPeriodicWork(MainActivity.this);
                    SleepPrefs.appendLog(MainActivity.this, enabled ? "自動同期をONにしました" : "自動同期をOFFにしました");
                    result.confirm(SleepSyncManager.buildStatusJson(MainActivity.this).toString());
                    return true;
                }
                if ("DUMP:sleepOpenPermission".equals(message)) {
                    openUsageAccessSettings();
                    result.confirm("");
                    return true;
                }
                if ("DUMP:sleepSyncNow".equals(message)) {
                    nativeExecutor.execute(() -> {
                        SleepSyncManager.SyncSummary summary =
                                SleepSyncManager.syncNow(getApplicationContext(), false);
                        dispatchNativeSleepSync(summary);
                    });
                    result.confirm("started");
                    return true;
                }
                if ("DUMP:sleepOpenNativeUI".equals(message)) {
                    startActivity(new Intent(MainActivity.this, SleepSensorActivity.class));
                    result.confirm("");
                    return true;
                }
                if ("DUMP:openVoiceAssistant".equals(message)) {
                    Intent vi = new Intent(MainActivity.this, DumpVoiceActivity.class);
                    try {
                        if (value != null && !value.trim().isEmpty()) {
                            JSONObject json = new JSONObject(value);
                            if (json.has("text") && !json.isNull("text")) {
                                vi.putExtra("text", json.optString("text", ""));
                            }
                            if (json.has("autoMic") && !json.isNull("autoMic")) {
                                vi.putExtra("autoMic", json.optBoolean("autoMic", true));
                            }
                        }
                    } catch (Exception ignored) {
                    }
                    startActivity(vi);
                    result.confirm("");
                    return true;
                }
                if ("DUMP:openGemini".equals(message)) {
                    String promptText = "";
                    JSONArray images = null;
                    try {
                        if (value != null && !value.trim().isEmpty()) {
                            JSONObject json = new JSONObject(value);
                            promptText = json.optString("text", "");
                            images = json.optJSONArray("images");
                        }
                    } catch (Exception ignored) {
                    }
                    if (images != null && images.length() > 0) {
                        result.confirm(openAiTargetWithMedia(
                                "gemini",
                                "Gemini",
                                new String[] { "com.google.android.apps.bard" },
                                "https://gemini.google.com/app",
                                promptText,
                                images).toString());
                    } else {
                        result.confirm(openGeminiWithPrompt(promptText).toString());
                    }
                    return true;
                }
                if ("DUMP:openAntigravity".equals(message)) {
                    String promptText = "";
                    JSONArray images = null;
                    try {
                        if (value != null && !value.trim().isEmpty()) {
                            JSONObject json = new JSONObject(value);
                            promptText = json.optString("text", "");
                            images = json.optJSONArray("images");
                        }
                    } catch (Exception ignored) {
                    }
                    if (images != null && images.length() > 0) {
                        result.confirm(openAiTargetWithMedia(
                                "antigravity",
                                "Antigravity",
                                new String[] { "com.google.android.apps.antigravity", "com.google.antigravity" },
                                "https://antigravity.google",
                                promptText,
                                images).toString());
                    } else {
                        result.confirm(openAntigravityWithPrompt(promptText).toString());
                    }
                    return true;
                }
                if ("DUMP:geoStatus".equals(message)) {
                    try {
                        JSONObject status = new JSONObject();
                        status.put("supported", true);
                        status.put("granted", hasLocationPermission());
                        result.confirm(status.toString());
                    } catch (Exception e) {
                        result.confirm("{\"supported\":true,\"granted\":false}");
                    }
                    return true;
                }
                if ("DUMP:geoOpenSettings".equals(message)) {
                    openAppDetailsSettings();
                    result.confirm("1");
                    return true;
                }
                if ("DUMP:clearNativeSession".equals(message)) {
                    SleepPrefs.clearSession(MainActivity.this);
                    SleepSyncManager.scheduleOrCancelPeriodicWork(MainActivity.this);
                    result.confirm("");
                    return true;
                }
                return false;
            }
        });
        IntentFilter downloadFilter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(downloadReceiver, downloadFilter, Context.RECEIVER_EXPORTED);
        } else {
            registerReceiver(downloadReceiver, downloadFilter);
        }
        downloadReceiverRegistered = true;
        lastSeenVoiceCommitAt = SleepPrefs.getLastVoiceCommitAt(this);
        handleInstallResult(launch);
        captureIncomingShare(launch);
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
        if (code == LOCATION_PERMISSION) {
            GeolocationPermissions.Callback cb = geoCallback;
            String origin = geoOrigin;
            geoCallback = null;
            geoOrigin = null;
            boolean granted = hasLocationPermission();
            if (!granted && permissions != null && results != null) {
                int len = Math.min(permissions.length, results.length);
                for (int i = 0; i < len; i++) {
                    if (results[i] == PackageManager.PERMISSION_GRANTED
                            && (android.Manifest.permission.ACCESS_COARSE_LOCATION.equals(permissions[i])
                                    || android.Manifest.permission.ACCESS_FINE_LOCATION.equals(permissions[i]))) {
                        granted = true;
                        break;
                    }
                }
            }
            lastReportedLocationGranted = granted;
            if (granted && trusted()) {
                if (cb != null) cb.invoke(origin, true, false);
                web.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('dump:native-geo-status',{detail:{granted:true}}));",
                        null);
                return;
            }
            if (cb != null) cb.invoke(origin, false, false);
            if (!shouldShowRequestPermissionRationale(android.Manifest.permission.ACCESS_COARSE_LOCATION)
                    && !shouldShowRequestPermissionRationale(android.Manifest.permission.ACCESS_FINE_LOCATION)) {
                showPermissionSettingsDialog("位置情報の許可が必要です",
                        "今日の天気と地域名を表示するには、DUMPの位置情報権限を許可してください。\n\n設定 → 権限 → 位置情報 →「アプリの使用中のみ許可」");
            } else {
                toast("位置情報が許可されなかったため、天気を取得できません");
            }
            return;
        }
        if (code != MEDIA_PERMISSION || mediaRequest == null) return;
        PermissionRequest request = mediaRequest;
        mediaRequest = null;
        boolean allGranted = results.length > 0;
        boolean deniedCamera = false;
        boolean deniedAudio = false;
        for (int i = 0; i < results.length; i++) {
            if (results[i] != PackageManager.PERMISSION_GRANTED) {
                allGranted = false;
                if (i < permissions.length) {
                    if (android.Manifest.permission.CAMERA.equals(permissions[i])) deniedCamera = true;
                    if (android.Manifest.permission.RECORD_AUDIO.equals(permissions[i])) deniedAudio = true;
                }
            }
        }
        if (allGranted && trusted()) {
            request.grant(request.getResources());
            return;
        }
        request.deny();
        // After "don't ask again" Android denies instantly without UI, so explain every time.
        if (deniedCamera && !shouldShowRequestPermissionRationale(android.Manifest.permission.CAMERA)) {
            showPermissionSettingsDialog("カメラの許可が必要です",
                    "QRコードを読み取るには、DUMPのカメラ権限を許可してください。\n\n設定 → 権限 → カメラ →「アプリの使用中のみ許可」");
        } else if (deniedAudio && !shouldShowRequestPermissionRationale(android.Manifest.permission.RECORD_AUDIO)) {
            showPermissionSettingsDialog("マイクの許可が必要です",
                    "音声入力を使うには、DUMPのマイク権限を許可してください。\n\n設定 → 権限 → マイク →「アプリの使用中のみ許可」");
        } else if (deniedCamera) {
            toast("カメラが許可されなかったため、QRコードを読み取れません");
        } else if (deniedAudio) {
            toast("マイクが許可されなかったため、音声入力を利用できません");
        }
    }

    private boolean hasLocationPermission() {
        return checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isTrustedOrigin(String origin) {
        if (origin == null) return false;
        String normalized = origin.endsWith("/") ? origin : origin + "/";
        return HOME.equals(normalized);
    }

    private void openAppDetailsSettings() {
        try {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", getPackageName(), null)));
        } catch (ActivityNotFoundException e) {
            toast("設定画面を開けません");
        }
    }

    private void showPermissionSettingsDialog(String title, String message) {
        new AlertDialog.Builder(this)
                .setTitle(title)
                .setMessage(message)
                .setPositiveButton("設定を開く", (d, w) -> openAppDetailsSettings())
                .setNegativeButton("閉じる", null)
                .show();
    }

    private void openUsageAccessSettings() {
        try {
            Intent i = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            i.setData(Uri.parse("package:" + getPackageName()));
            startActivity(i);
        } catch (ActivityNotFoundException | SecurityException e) {
            try {
                startActivity(new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS));
            } catch (Exception ignored) {
                toast("設定画面を開けません");
            }
        }
    }

    private void dispatchNativeSleepSync(SleepSyncManager.SyncSummary summary) {
        String detailJson = summary.toJson().toString();
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed() || !trusted()) return;
            web.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('dump:native-sleep-sync',{detail:" + detailJson + "}));",
                    null);
        });
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (trusted()) {
            deliverShareToWeb();
            String statusJson = SleepSyncManager.buildStatusJson(this).toString();
            web.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('dump:native-sleep-status',{detail:" + statusJson + "}));",
                    null);
            long commitAt = SleepPrefs.getLastVoiceCommitAt(this);
            if (commitAt > lastSeenVoiceCommitAt) {
                lastSeenVoiceCommitAt = commitAt;
                web.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('dump:native-voice-committed'));",
                        null);
            }
            boolean locGranted = hasLocationPermission();
            if (locGranted != lastReportedLocationGranted) {
                lastReportedLocationGranted = locGranted;
                web.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('dump:native-geo-status',{detail:{granted:" + locGranted + "}}));",
                        null);
            }
        }
    }

    @Override protected void onPause() {
        resumed = false;
        super.onPause();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (handleInstallResult(intent)) return;
        if (handleLogin(intent) && opening != null) opening.dismiss();
        captureIncomingShare(intent);
    }

    private boolean isAllowedApk(Uri uri) {
        if (uri == null || !"https".equals(uri.getScheme())) return false;
        String host = uri.getEncodedAuthority();
        String path = uri.getEncodedPath();
        if (host == null || path == null) return false;
        return "dump-app.pages.dev".equals(host) && "/dump.apk".equals(path);
    }

    private String apkFileName(Uri uri) {
        String last = uri.getLastPathSegment();
        if (last != null && last.matches("[a-zA-Z0-9._-]{1,80}") && last.endsWith(".apk")) return last;
        return "dump.apk";
    }

    private void downloadApk(Uri uri) {
        if (!trusted() || !isAllowedApk(uri)) return;
        DownloadManager dm = getSystemService(DownloadManager.class);
        if (dm == null) { openExternal(uri); return; }
        if (activeDownloadId != -1L) {
            boolean inProgress = false;
            try (Cursor cursor = dm.query(new DownloadManager.Query().setFilterById(activeDownloadId))) {
                if (cursor != null && cursor.moveToFirst()) {
                    int idx = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
                    int status = idx >= 0 ? cursor.getInt(idx) : -1;
                    inProgress = status == DownloadManager.STATUS_PENDING || status == DownloadManager.STATUS_RUNNING;
                }
            }
            if (inProgress) {
                toast("APKをダウンロード中です…");
                return;
            }
            activeDownloadId = -1L;
        }
        String filename = apkFileName(uri);
        DownloadManager.Request req = new DownloadManager.Request(uri)
                .setTitle(filename)
                .setDescription("DUMP APKをダウンロード中…")
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);
        try {
            activeDownloadId = dm.enqueue(req);
            toast(filename + " のダウンロードを開始しました");
        } catch (Exception e) {
            openExternal(uri);
        }
    }

    private void startInstall(long downloadId) {
        if (!getPackageManager().canRequestPackageInstalls()) {
            pendingInstallDownloadId = downloadId;
            new AlertDialog.Builder(this)
                    .setTitle("インストールの許可が必要です")
                    .setMessage("APKを「ダウンロード」フォルダに保存しました。\n\nDUMPアプリからそのままインストールするには「この提供元のアプリを許可」をオンにしてください。")
                    .setPositiveButton("設定を開く", (d, w) -> {
                        try {
                            startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.fromParts("package", getPackageName(), null)), INSTALL_PERMISSION);
                        } catch (ActivityNotFoundException | SecurityException e) {
                            pendingInstallDownloadId = -1L;
                            toast("APKは「ダウンロード」フォルダに保存されました。ファイルアプリから開いてインストールしてください");
                        }
                    })
                    .setNegativeButton("閉じる", (d, w) -> pendingInstallDownloadId = -1L)
                    .setOnCancelListener(d -> pendingInstallDownloadId = -1L)
                    .show();
            return;
        }
        installDownloadedApk(downloadId);
    }

    private void installDownloadedApk(long downloadId) {
        new Thread(() -> {
            DownloadManager dm = getSystemService(DownloadManager.class);
            if (dm == null) {
                runOnUiThread(() -> toast("APKは「ダウンロード」フォルダに保存されました。ファイルアプリから開いてインストールしてください"));
                return;
            }
            PackageInstaller.Session session = null;
            boolean committed = false;
            try (ParcelFileDescriptor pfd = dm.openDownloadedFile(downloadId)) {
                if (pfd == null) {
                    runOnUiThread(() -> toast("APKは「ダウンロード」フォルダに保存されました。ファイルアプリから開いてインストールしてください"));
                    return;
                }
                long statSize = pfd.getStatSize();
                long size = statSize > 0 ? statSize : -1L;
                PackageInstaller installer = getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params =
                        new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                int sessionId = installer.createSession(params);
                session = installer.openSession(sessionId);
                try (FileInputStream in = new FileInputStream(pfd.getFileDescriptor());
                     OutputStream out = session.openWrite("base.apk", 0, size)) {
                    byte[] buffer = new byte[8192];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                    }
                    session.fsync(out);
                }
                Intent callback = new Intent(this, MainActivity.class).setAction(ACTION_INSTALL_RESULT);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT
                        | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                PendingIntent pi = PendingIntent.getActivity(this, sessionId, callback, flags);
                session.commit(pi.getIntentSender());
                committed = true;
            } catch (IOException | SecurityException e) {
                runOnUiThread(() -> toast("APKは「ダウンロード」フォルダに保存されました。ファイルアプリから開いてインストールしてください"));
            } finally {
                if (session != null) {
                    if (!committed) {
                        try { session.abandon(); } catch (Exception ignored) {}
                    }
                    session.close();
                }
            }
        }).start();
    }

    @SuppressWarnings("deprecation")
    private boolean handleInstallResult(Intent intent) {
        if (intent == null || !ACTION_INSTALL_RESULT.equals(intent.getAction())) return false;
        setIntent(new Intent(this, MainActivity.class));
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = Build.VERSION.SDK_INT >= 33
                    ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                    : intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                try { startActivity(confirm); }
                catch (ActivityNotFoundException | SecurityException e) {
                    toast("インストール画面を開けませんでした。「ダウンロード」フォルダのAPKから再試行できます");
                }
            }
        } else if (status == PackageInstaller.STATUS_SUCCESS) {
            toast("APKをインストールしました");
        } else if (status != PackageInstaller.STATUS_FAILURE_ABORTED) {
            toast("インストールできませんでした。「ダウンロード」フォルダのAPKから再試行できます");
        }
        return true;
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

    private JSONObject openGeminiWithPrompt(String rawText) {
        JSONObject out = new JSONObject();
        String trimmed = rawText == null ? "" : rawText.trim();
        if (trimmed.isEmpty()) {
            try {
                out.put("ok", false);
                out.put("mode", "empty");
                out.put("copied", false);
            } catch (Exception ignored) {
            }
            return out;
        }
        boolean copied = false;
        try {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(ClipData.newPlainText("DUMP Prompt", trimmed));
                copied = true;
            }
        } catch (Exception ignored) {
        }
        String intentText = trimmed.length() > 100000 ? trimmed.substring(0, 100000) : trimmed;
        PackageManager pm = getPackageManager();
        boolean launched = false;
        String mode = "none";

        try {
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType("text/plain");
            sendIntent.putExtra(Intent.EXTRA_TEXT, intentText);
            sendIntent.setPackage("com.google.android.apps.bard");
            sendIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (sendIntent.resolveActivity(pm) != null) {
                startActivity(sendIntent);
                launched = true;
                mode = "send";
            }
        } catch (ActivityNotFoundException | SecurityException ignored) {
        }

        if (!launched) {
            try {
                Intent processIntent = new Intent(Intent.ACTION_PROCESS_TEXT);
                processIntent.setType("text/plain");
                processIntent.putExtra(Intent.EXTRA_PROCESS_TEXT, intentText);
                processIntent.putExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, true);
                processIntent.setPackage("com.google.android.apps.bard");
                processIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (processIntent.resolveActivity(pm) != null) {
                    startActivity(processIntent);
                    launched = true;
                    mode = "process_text";
                }
            } catch (ActivityNotFoundException | SecurityException ignored) {
            }
        }

        if (!launched) {
            try {
                Intent launchIntent = pm.getLaunchIntentForPackage("com.google.android.apps.bard");
                if (launchIntent != null) {
                    launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(launchIntent);
                    toast("プロンプトをコピーしました。Geminiに貼り付けてください");
                    launched = true;
                    mode = "launch";
                }
            } catch (ActivityNotFoundException | SecurityException ignored) {
            }
        }

        if (!launched) {
            try {
                Intent webIntent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://gemini.google.com/app"));
                webIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(webIntent);
                toast("プロンプトをコピーしました。Geminiに貼り付けてください");
                launched = true;
                mode = "web";
            } catch (ActivityNotFoundException | SecurityException ignored) {
            }
        }

        try {
            out.put("ok", launched);
            out.put("mode", mode);
            out.put("copied", copied);
        } catch (Exception ignored) {
        }
        return out;
    }

    private JSONObject openAntigravityWithPrompt(String rawText) {
        JSONObject out = new JSONObject();
        String trimmed = rawText == null ? "" : rawText.trim();
        if (trimmed.isEmpty()) {
            try {
                out.put("ok", false);
                out.put("mode", "empty");
                out.put("copied", false);
            } catch (Exception ignored) {
            }
            return out;
        }
        boolean copied = false;
        try {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(ClipData.newPlainText("DUMP Prompt", trimmed));
                copied = true;
            }
        } catch (Exception ignored) {
        }
        String intentText = trimmed.length() > 100000 ? trimmed.substring(0, 100000) : trimmed;
        String[] pkgs = new String[] { "com.google.android.apps.antigravity", "com.google.antigravity" };
        PackageManager pm = getPackageManager();
        boolean launched = false;
        String mode = "none";

        for (String pkg : pkgs) {
            if (launched) break;
            try {
                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.setType("text/plain");
                sendIntent.putExtra(Intent.EXTRA_TEXT, intentText);
                sendIntent.setPackage(pkg);
                sendIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (sendIntent.resolveActivity(pm) != null) {
                    startActivity(sendIntent);
                    launched = true;
                    mode = "send";
                }
            } catch (ActivityNotFoundException | SecurityException ignored) {
            }
        }

        if (!launched) {
            for (String pkg : pkgs) {
                if (launched) break;
                try {
                    Intent processIntent = new Intent(Intent.ACTION_PROCESS_TEXT);
                    processIntent.setType("text/plain");
                    processIntent.putExtra(Intent.EXTRA_PROCESS_TEXT, intentText);
                    processIntent.putExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, true);
                    processIntent.setPackage(pkg);
                    processIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (processIntent.resolveActivity(pm) != null) {
                        startActivity(processIntent);
                        launched = true;
                        mode = "process_text";
                    }
                } catch (ActivityNotFoundException | SecurityException ignored) {
                }
            }
        }

        if (!launched) {
            for (String pkg : pkgs) {
                if (launched) break;
                try {
                    Intent launchIntent = pm.getLaunchIntentForPackage(pkg);
                    if (launchIntent != null) {
                        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(launchIntent);
                        toast("プロンプトをコピーしました。Antigravityに貼り付けてください");
                        launched = true;
                        mode = "launch";
                    }
                } catch (ActivityNotFoundException | SecurityException ignored) {
                }
            }
        }

        if (!launched) {
            try {
                Intent webIntent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://antigravity.google"));
                webIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(webIntent);
                toast("プロンプトをコピーしました。Antigravityに貼り付けてください");
                launched = true;
                mode = "web";
            } catch (ActivityNotFoundException | SecurityException ignored) {
            }
        }

        try {
            out.put("ok", launched);
            out.put("mode", mode);
            out.put("copied", copied);
        } catch (Exception ignored) {
        }
        return out;
    }

    private JSONObject openAiTargetWithMedia(
            final String target,
            final String appName,
            final String[] pkgs,
            final String webUrl,
            final String rawText,
            final JSONArray rawImages) {
        JSONObject out = new JSONObject();
        final String trimmed = rawText == null ? "" : rawText.trim();
        boolean copied = false;
        if (!trimmed.isEmpty()) {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("DUMP Prompt", trimmed));
                    copied = true;
                }
            } catch (Exception ignored) {
            }
        }
        final boolean finalCopied = copied;
        final List<JSONObject> imageSpecs = new ArrayList<>();
        if (rawImages != null) {
            for (int i = 0; i < rawImages.length() && imageSpecs.size() < SHARE_IMAGE_MAX; i++) {
                JSONObject item = rawImages.optJSONObject(i);
                if (item != null) imageSpecs.add(item);
            }
        }

        nativeExecutor.execute(() -> {
            ArrayList<Uri> uris = new ArrayList<>();
            File dir = new File(getCacheDir(), DumpShareProvider.SUBDIR);
            if (!dir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
            }
            long now = System.currentTimeMillis();
            File[] existing = dir.listFiles();
            if (existing != null) {
                long maxAgeMs = 10L * 60L * 1000L;
                for (File f : existing) {
                    if (f.isFile() && now - f.lastModified() > maxAgeMs) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }

            long batch = now;
            for (int i = 0; i < imageSpecs.size(); i++) {
                JSONObject spec = imageSpecs.get(i);
                String dataUrl = spec.optString("dataUrl", "");
                String url = spec.optString("url", "");
                String mimeHint = spec.optString("mimeType", "");
                File saved = saveOutboundAiImage(dir, batch, i, dataUrl, url, mimeHint);
                if (saved != null && saved.isFile() && saved.length() > 0) {
                    uris.add(DumpShareProvider.uriForFile(saved.getName()));
                }
            }

            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                if (uris.isEmpty()) {
                    if (!trimmed.isEmpty()) {
                        JSONObject fallbackRes = "gemini".equals(target)
                                ? openGeminiWithPrompt(trimmed)
                                : openAntigravityWithPrompt(trimmed);
                        boolean ok = fallbackRes.optBoolean("ok", false);
                        String mode = fallbackRes.optString("mode", "none");
                        boolean fbCopied = fallbackRes.optBoolean("copied", finalCopied);
                        notifyNativeAiHandoffResult(target, ok, mode, fbCopied, 0, 0, true, true);
                    } else {
                        notifyNativeAiHandoffResult(target, false, "media_failed", finalCopied, 0, 0, false, true);
                    }
                    return;
                }

                String intentText = trimmed.length() > 100000 ? trimmed.substring(0, 100000) : trimmed;
                PackageManager pm = getPackageManager();
                boolean launched = false;
                String mode = "none";
                int sentCount = 0;

                for (String pkg : pkgs) {
                    if (launched) break;
                    try {
                        Intent sendIntent = buildMediaSendIntent(uris, intentText, pkg);
                        if (sendIntent.resolveActivity(pm) != null) {
                            startActivity(sendIntent);
                            launched = true;
                            mode = "send_media";
                            sentCount = uris.size();
                        }
                    } catch (ActivityNotFoundException | SecurityException ignored) {
                    }
                }

                if (!launched && uris.size() > 1) {
                    ArrayList<Uri> single = new ArrayList<>();
                    single.add(uris.get(0));
                    for (String pkg : pkgs) {
                        if (launched) break;
                        try {
                            Intent sendIntent = buildMediaSendIntent(single, intentText, pkg);
                            if (sendIntent.resolveActivity(pm) != null) {
                                startActivity(sendIntent);
                                launched = true;
                                mode = "send_media_single";
                                sentCount = 1;
                            }
                        } catch (ActivityNotFoundException | SecurityException ignored) {
                        }
                    }
                }

                if (!launched) {
                    try {
                        Intent base = buildMediaSendIntent(uris, intentText, null);
                        Intent chooser = Intent.createChooser(base, appName + "へ送る");
                        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(chooser);
                        launched = true;
                        mode = "chooser_media";
                        sentCount = uris.size();
                    } catch (ActivityNotFoundException | SecurityException ignored) {
                    }
                }

                notifyNativeAiHandoffResult(target, launched, mode, finalCopied, sentCount, uris.size(), !trimmed.isEmpty(), false);
            });
        });

        try {
            out.put("ok", true);
            out.put("mode", "async_media");
            out.put("copied", copied);
            out.put("count", imageSpecs.size());
        } catch (Exception ignored) {
        }
        return out;
    }

    private File saveOutboundAiImage(File dir, long batch, int index, String dataUrl, String remoteUrl, String mimeHint) {
        if (dataUrl != null && dataUrl.startsWith("data:")) {
            int marker = dataUrl.indexOf(";base64,");
            if (marker > 5) {
                String mime = dataUrl.substring(5, marker).trim().toLowerCase(Locale.US);
                String b64 = dataUrl.substring(marker + 8);
                try {
                    byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                    if (bytes == null || bytes.length == 0 || bytes.length > SHARE_IMAGE_MAX_BYTES) return null;
                    String ext = imageExtensionFromMime(mime.isEmpty() ? mimeHint : mime, "");
                    File out = new File(dir, "ai-" + batch + "-" + index + "." + ext);
                    try (FileOutputStream os = new FileOutputStream(out)) {
                        os.write(bytes);
                    }
                    return out;
                } catch (Exception ignored) {
                    return null;
                }
            }
        }
        if (remoteUrl != null && remoteUrl.startsWith("https://dump-media.hatterisk3.workers.dev/img/")) {
            HttpURLConnection conn = null;
            File out = null;
            try {
                conn = (HttpURLConnection) new URL(remoteUrl).openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(15000);
                conn.connect();
                if (conn.getResponseCode() != 200) return null;
                String contentType = conn.getContentType();
                if (contentType != null) {
                    int semi = contentType.indexOf(';');
                    if (semi >= 0) contentType = contentType.substring(0, semi);
                    contentType = contentType.trim().toLowerCase(Locale.US);
                }
                String ext = imageExtensionFromMime(
                        (contentType != null && contentType.startsWith("image/")) ? contentType : mimeHint,
                        remoteUrl);
                out = new File(dir, "ai-" + batch + "-" + index + "." + ext);
                try (InputStream in = conn.getInputStream();
                     FileOutputStream os = new FileOutputStream(out)) {
                    byte[] buf = new byte[8192];
                    int n;
                    int total = 0;
                    while ((n = in.read(buf)) >= 0) {
                        total += n;
                        if (total > SHARE_IMAGE_MAX_BYTES) {
                            os.close();
                            //noinspection ResultOfMethodCallIgnored
                            out.delete();
                            return null;
                        }
                        os.write(buf, 0, n);
                    }
                }
                return out.length() > 0 ? out : null;
            } catch (Exception ignored) {
                if (out != null && out.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    out.delete();
                }
                return null;
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        return null;
    }

    private String imageExtensionFromMime(String mime, String url) {
        String m = mime == null ? "" : mime.toLowerCase(Locale.US);
        if (m.contains("png")) return "png";
        if (m.contains("webp")) return "webp";
        if (m.contains("gif")) return "gif";
        if (m.contains("jpeg") || m.contains("jpg")) return "jpg";
        String u = url == null ? "" : url.toLowerCase(Locale.US);
        int q = u.indexOf('?');
        if (q >= 0) u = u.substring(0, q);
        if (u.endsWith(".png")) return "png";
        if (u.endsWith(".webp")) return "webp";
        if (u.endsWith(".gif")) return "gif";
        return "jpg";
    }

    private Intent buildMediaSendIntent(ArrayList<Uri> sendUris, String text, String pkg) {
        Intent intent;
        if (sendUris.size() > 1) {
            intent = new Intent(Intent.ACTION_SEND_MULTIPLE);
            intent.setType("image/*");
            intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, sendUris);
        } else {
            intent = new Intent(Intent.ACTION_SEND);
            intent.setType("image/*");
            intent.putExtra(Intent.EXTRA_STREAM, sendUris.get(0));
        }
        if (text != null && !text.isEmpty()) {
            intent.putExtra(Intent.EXTRA_TEXT, text);
        }
        ClipData clip = new ClipData("DUMP Images", new String[] { "image/*" }, new ClipData.Item(sendUris.get(0)));
        for (int i = 1; i < sendUris.size(); i++) {
            clip.addItem(new ClipData.Item(sendUris.get(i)));
        }
        intent.setClipData(clip);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        if (pkg != null) {
            intent.setPackage(pkg);
            for (Uri u : sendUris) {
                try {
                    grantUriPermission(pkg, u, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (Exception ignored) {
                }
            }
        }
        return intent;
    }

    private void notifyNativeAiHandoffResult(
            String target,
            boolean ok,
            String mode,
            boolean copied,
            int sentCount,
            int totalImages,
            boolean hasText,
            boolean imageFailed) {
        if (web == null || !trusted() || isFinishing() || isDestroyed()) return;
        JSONObject res = new JSONObject();
        try {
            res.put("target", target);
            res.put("ok", ok);
            res.put("mode", mode);
            res.put("copied", copied);
            res.put("sentCount", sentCount);
            res.put("totalImages", totalImages);
            res.put("hasText", hasText);
            res.put("imageFailed", imageFailed);
        } catch (Exception ignored) {
        }
        String js = "if(window.__onDumpNativeAiHandoffResult){window.__onDumpNativeAiHandoffResult("
                + JSONObject.quote(res.toString()) + ");}void 0";
        web.evaluateJavascript(js, null);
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
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        launch(intent, FILES);
    }

    private Uri[] extractChooserUris(int status, Intent data) {
        if (status != RESULT_OK || data == null) return null;
        List<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null && clip.getItemCount() > 0) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                ClipData.Item item = clip.getItemAt(i);
                Uri uri = item != null ? item.getUri() : null;
                if (uri != null && ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
                    uris.add(uri);
                }
            }
            if (!uris.isEmpty()) return uris.toArray(new Uri[0]);
        }
        Uri single = data.getData();
        if (single != null && ContentResolver.SCHEME_CONTENT.equals(single.getScheme())) {
            return new Uri[] { single };
        }
        Uri[] parsed = WebChromeClient.FileChooserParams.parseResult(status, data);
        if (parsed != null) {
            for (Uri uri : parsed) {
                if (uri != null && ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
                    uris.add(uri);
                }
            }
        }
        return uris.isEmpty() ? null : uris.toArray(new Uri[0]);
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
        if (code == INSTALL_PERMISSION) {
            long id = pendingInstallDownloadId;
            pendingInstallDownloadId = -1L;
            if (id != -1L) {
                if (getPackageManager().canRequestPackageInstalls()) installDownloadedApk(id);
                else toast("APKは「ダウンロード」フォルダに保存されています");
            }
            return;
        }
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
            complete(extractChooserUris(status, data));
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

    private boolean isShareIntent(Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        return Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action);
    }

    private void captureIncomingShare(Intent intent) {
        if (!isShareIntent(intent)) return;
        final Intent snapshot = new Intent(intent);
        setIntent(new Intent(this, MainActivity.class).setAction(Intent.ACTION_MAIN));
        nativeExecutor.execute(() -> {
            ingestShareIntent(snapshot);
            runOnUiThread(this::deliverShareToWeb);
        });
    }

    private void ingestShareIntent(Intent intent) {
        String type = intent.getType() == null ? "" : intent.getType().toLowerCase(Locale.US);
        String title = extraText(intent, Intent.EXTRA_SUBJECT);
        String text = extraText(intent, Intent.EXTRA_TEXT);
        if (text.isEmpty()) text = clipText(intent);
        LinkedHashSet<Uri> uris = new LinkedHashSet<>();
        collectShareUris(intent, uris);
        List<File> files = new ArrayList<>();
        List<String> mimes = new ArrayList<>();
        List<String> names = new ArrayList<>();
        File dir = new File(getCacheDir(), "share");
        clearShareDir(dir);
        if (!dir.exists() && !dir.mkdirs()) {
            // Keep going so text shares still work even if image cache cannot be created.
        }
        int index = 0;
        for (Uri uri : uris) {
            if (index >= SHARE_IMAGE_MAX) break;
            if (uri == null) continue;
            String mime = "";
            try { mime = getContentResolver().getType(uri); } catch (Exception ignored) { }
            if (mime == null) mime = "";
            mime = mime.toLowerCase(Locale.US);
            boolean imageMime = mime.startsWith("image/") || type.startsWith("image/");
            if (!imageMime && !mime.isEmpty() && !mime.equals("application/octet-stream")) continue;
            File out = new File(dir, "img-" + index);
            if (!copyShareUri(uri, out)) continue;
            files.add(out);
            mimes.add(mime.startsWith("image/") ? mime : "image/jpeg");
            names.add(shareFileName(uri, index, mime));
            index++;
        }
        try {
            JSONObject json = new JSONObject();
            json.put("title", title);
            json.put("text", text);
            json.put("url", "");
            JSONArray images = new JSONArray();
            for (int i = 0; i < files.size(); i++) {
                JSONObject img = new JSONObject();
                img.put("id", String.valueOf(i));
                img.put("path", "/__dump_share_img__/" + i);
                img.put("mime", mimes.get(i));
                img.put("name", names.get(i));
                images.put(img);
            }
            json.put("images", images);
            synchronized (shareLock) {
                pendingShareFiles.clear();
                pendingShareMimes.clear();
                pendingShareFiles.addAll(files);
                pendingShareMimes.addAll(mimes);
                pendingShareJson = json.toString();
            }
        } catch (Exception ignored) {
            synchronized (shareLock) {
                pendingShareJson = null;
            }
        }
    }

    private String extraText(Intent intent, String key) {
        try {
            CharSequence value = intent.getCharSequenceExtra(key);
            return value == null ? "" : value.toString().trim();
        } catch (Exception e) {
            return "";
        }
    }

    private String clipText(Intent intent) {
        ClipData clip = intent.getClipData();
        if (clip == null) return "";
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < clip.getItemCount(); i++) {
            ClipData.Item item = clip.getItemAt(i);
            if (item == null || item.getText() == null) continue;
            String part = item.getText().toString().trim();
            if (part.isEmpty()) continue;
            if (out.length() > 0) out.append('\n');
            out.append(part);
        }
        return out.toString();
    }

    private void collectShareUris(Intent intent, Set<Uri> uris) {
        try {
            if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
                ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (list != null) uris.addAll(list);
            } else {
                Uri single = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (single != null) uris.add(single);
            }
        } catch (Exception ignored) { }
        ClipData clip = intent.getClipData();
        if (clip == null) return;
        for (int i = 0; i < clip.getItemCount(); i++) {
            ClipData.Item item = clip.getItemAt(i);
            Uri uri = item == null ? null : item.getUri();
            if (uri != null) uris.add(uri);
        }
    }

    private boolean copyShareUri(Uri uri, File out) {
        try (InputStream in = getContentResolver().openInputStream(uri);
             OutputStream os = new FileOutputStream(out)) {
            if (in == null) return false;
            byte[] buf = new byte[8192];
            int n;
            int total = 0;
            while ((n = in.read(buf)) >= 0) {
                total += n;
                if (total > SHARE_IMAGE_MAX_BYTES) {
                    os.close();
                    //noinspection ResultOfMethodCallIgnored
                    out.delete();
                    return false;
                }
                os.write(buf, 0, n);
            }
            return out.length() > 0;
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            out.delete();
            return false;
        }
    }

    private String shareFileName(Uri uri, int index, String mime) {
        String last = uri == null ? null : uri.getLastPathSegment();
        if (last != null) {
            last = last.replaceAll("[^A-Za-z0-9._-]", "_");
            if (last.length() > 80) last = last.substring(last.length() - 80);
            if (last.matches(".*\\.[A-Za-z0-9]{2,5}")) return last;
        }
        String ext = "jpg";
        if (mime != null && mime.contains("png")) ext = "png";
        else if (mime != null && mime.contains("webp")) ext = "webp";
        else if (mime != null && mime.contains("gif")) ext = "gif";
        return "share-" + (index + 1) + "." + ext;
    }

    private void clearShareDir(File dir) {
        File[] kids = dir.listFiles();
        if (kids == null) return;
        for (File kid : kids) {
            //noinspection ResultOfMethodCallIgnored
            kid.delete();
        }
    }

    private String takeShareMeta() {
        synchronized (shareLock) {
            String json = pendingShareJson;
            pendingShareJson = null;
            return json == null ? "" : json;
        }
    }

    private void clearPendingShare(boolean deleteFiles) {
        synchronized (shareLock) {
            pendingShareJson = null;
            if (deleteFiles) {
                pendingShareFiles.clear();
                pendingShareMimes.clear();
                clearShareDir(new File(getCacheDir(), "share"));
            }
        }
    }

    private void deliverShareToWeb() {
        if (web == null || !trusted()) return;
        boolean hasShare;
        synchronized (shareLock) {
            hasShare = pendingShareJson != null && !pendingShareJson.isEmpty();
        }
        if (!hasShare) return;
        web.evaluateJavascript(
                "window.dispatchEvent(new Event('dump:native-share'));"
                        + "if(window.dumpReceiveNativeShare){window.dumpReceiveNativeShare();}",
                null);
    }

    private WebResourceResponse serveShareImage(Uri uri) {
        if (uri == null || !"https".equals(uri.getScheme())) return null;
        if (!"dump-app.pages.dev".equals(uri.getEncodedAuthority())) return null;
        String path = uri.getPath();
        if (path == null || !path.startsWith("/__dump_share_img__/")) return null;
        String id = path.substring("/__dump_share_img__/".length());
        if (!id.matches("[0-9]{1,2}")) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
        int index = Integer.parseInt(id);
        File file;
        String mime;
        synchronized (shareLock) {
            if (index < 0 || index >= pendingShareFiles.size()) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
            file = pendingShareFiles.get(index);
            mime = index < pendingShareMimes.size() ? pendingShareMimes.get(index) : "image/jpeg";
        }
        try {
            return new WebResourceResponse(mime, null, new FileInputStream(file));
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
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
        nativeExecutor.shutdownNow();
        if (downloadReceiverRegistered) {
            downloadReceiverRegistered = false;
            try { unregisterReceiver(downloadReceiver); } catch (IllegalArgumentException ignored) {}
        }
        if (picker != null) picker.dismiss();
        geoCallback = null;
        geoOrigin = null;
        complete(null);
        web.destroy();
        super.onDestroy();
    }
}
