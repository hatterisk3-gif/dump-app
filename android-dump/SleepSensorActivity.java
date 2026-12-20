package dev.dumpapp.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class SleepSensorActivity extends Activity {
    private static final int COLOR_BG_PRIMARY = 0xFF0B0E14;
    private static final int COLOR_BG_CARD = 0xFF111621;
    private static final int COLOR_SURFACE_INPUT = 0xFF0C1019;
    private static final int COLOR_BORDER_SUBTLE = 0xFF2A3346;
    private static final int COLOR_INDIGO = 0xFF6366F1;
    private static final int COLOR_EMERALD = 0xFF10B981;
    private static final int COLOR_AMBER = 0xFFF59E0B;
    private static final int COLOR_TEXT_PRIMARY = 0xFFEEF2F7;
    private static final int COLOR_TEXT_MUTED = 0xFF9AA7BC;

    private final ZoneId jstZone = ZoneId.of("Asia/Tokyo");
    private final DateTimeFormatter spanFmt = DateTimeFormatter.ofPattern("M/d HH:mm");
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private boolean isFetchingRemoteConfig;

    private TextView tvPermissionStatus;
    private Button btnGrantPermission;
    private Switch switchAutoSync;
    private TextView tvLastSync;
    private Button btnSyncNow;
    private Button btnPingTest;
    private LinearLayout previewContainer;
    private TextView tvPreviewEmpty;
    private TextView tvDiagnostics;
    private TextView tvTokenStatus;
    private EditText etMinSleep;
    private EditText etMergeGap;
    private EditText etStartDelay;
    private Button btnSaveSettings;
    private TextView tvLogs;
    private boolean suppressSwitchCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(COLOR_BG_PRIMARY);
        getWindow().setNavigationBarColor(COLOR_BG_PRIMARY);
        buildUi();
        loadSettingsIntoViews();
    }

    @Override
    protected void onResume() {
        super.onResume();
        SleepSyncManager.scheduleOrCancelPeriodicWork(this);
        refreshAll();
        fetchRemoteConfigIfConfigured();
    }

    @Override
    protected void onDestroy() {
        executor.shutdownNow();
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private GradientDrawable rounded(int fillColor, int radiusDp, int strokeColor, int strokeDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fillColor);
        d.setCornerRadius(dp(radiusDp));
        if (strokeDp > 0) d.setStroke(dp(strokeDp), strokeColor);
        return d;
    }

    private LinearLayout makeCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(rounded(COLOR_BG_CARD, 14, COLOR_BORDER_SUBTLE, 1));
        card.setPadding(dp(14), dp(14), dp(14), dp(14));
        return card;
    }

    private LinearLayout.LayoutParams cardParams() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(12);
        return lp;
    }

    private TextView makeLabel(String text, int color, float sp, boolean bold) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTextColor(color);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        if (bold) tv.setTypeface(null, Typeface.BOLD);
        return tv;
    }

    private Button makeButton(String text, int bgColor, int textColor, int heightDp, int strokeColor) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextColor(textColor);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        b.setTypeface(null, Typeface.BOLD);
        b.setBackground(rounded(bgColor, 10, strokeColor, strokeColor != 0 ? 1 : 0));
        b.setMinHeight(0);
        b.setMinimumHeight(0);
        b.setPadding(dp(12), 0, dp(12), 0);
        b.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(heightDp)));
        return b;
    }

    private EditText makeNumberInput() {
        EditText et = new EditText(this);
        et.setInputType(InputType.TYPE_CLASS_NUMBER);
        et.setTextColor(COLOR_TEXT_PRIMARY);
        et.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        et.setTypeface(Typeface.MONOSPACE);
        et.setBackground(rounded(COLOR_SURFACE_INPUT, 10, COLOR_BORDER_SUBTLE, 1));
        et.setPadding(dp(12), 0, dp(12), 0);
        et.setSingleLine(true);
        return et;
    }

    private LinearLayout.LayoutParams topMargin(int dpVal) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(dpVal);
        return lp;
    }

    @SuppressWarnings("deprecation")
    private void buildUi() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(COLOR_BG_PRIMARY);
        scroll.setFillViewport(true);
        scroll.setOnApplyWindowInsetsListener((v, insets) -> {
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

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(16), dp(14), dp(16), dp(24));

        // Back button + Header
        Button btnBack = makeButton("← DUMPに戻る", COLOR_SURFACE_INPUT, COLOR_TEXT_MUTED, 36, COLOR_BORDER_SUBTLE);
        LinearLayout.LayoutParams backLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, dp(36));
        backLp.bottomMargin = dp(12);
        btnBack.setOnClickListener(v -> finish());
        content.addView(btnBack, backLp);

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams headerLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        headerLp.bottomMargin = dp(14);
        header.addView(makeLabel("🌙 睡眠センサー（DUMP内蔵）", COLOR_TEXT_PRIMARY, 18, true));
        TextView sub = makeLabel("OS画面履歴から自動検出してDUMPへ同期（常駐なし）", COLOR_TEXT_MUTED, 11, false);
        header.addView(sub, topMargin(2));
        content.addView(header, headerLp);

        // Quick voice launch card
        LinearLayout voiceCard = makeCard();
        voiceCard.addView(makeLabel("🎙️ アシスタント・音声記録（DUMP記録）", COLOR_TEXT_PRIMARY, 14, true));
        voiceCard.addView(makeLabel(
                "DUMPアイコンの長押しショートカットやアシスタント起動からも直接呼び出せます。",
                COLOR_TEXT_MUTED, 12, false), topMargin(4));
        Button btnVoice = makeButton("🎙️ DUMP記録（音声入力）を開く", COLOR_INDIGO, COLOR_TEXT_PRIMARY, 42, 0);
        LinearLayout.LayoutParams voiceBtnLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(42));
        voiceBtnLp.topMargin = dp(10);
        btnVoice.setOnClickListener(v -> startActivity(new Intent(this, DumpVoiceActivity.class)));
        voiceCard.addView(btnVoice, voiceBtnLp);
        content.addView(voiceCard, cardParams());

        // Permission card
        LinearLayout permCard = makeCard();
        permCard.addView(makeLabel("🔐 OS権限ステータス", COLOR_TEXT_PRIMARY, 14, true));
        tvPermissionStatus = makeLabel("確認中...", COLOR_TEXT_MUTED, 12, false);
        permCard.addView(tvPermissionStatus, topMargin(4));
        btnGrantPermission = makeButton("使用状況へのアクセスを許可する", COLOR_AMBER, COLOR_BG_PRIMARY, 42, 0);
        LinearLayout.LayoutParams grantLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(42));
        grantLp.topMargin = dp(10);
        btnGrantPermission.setOnClickListener(v -> openUsageAccessSettings());
        permCard.addView(btnGrantPermission, grantLp);
        content.addView(permCard, cardParams());

        // Auto-sync card
        LinearLayout syncCard = makeCard();
        LinearLayout switchRow = new LinearLayout(this);
        switchRow.setOrientation(LinearLayout.HORIZONTAL);
        switchRow.setGravity(Gravity.CENTER_VERTICAL);

        LinearLayout switchTexts = new LinearLayout(this);
        switchTexts.setOrientation(LinearLayout.VERTICAL);
        switchTexts.addView(makeLabel("🔄 バックグラウンド自動同期", COLOR_TEXT_PRIMARY, 14, true));
        switchTexts.addView(makeLabel("約2時間おきに未送信の睡眠を自動送信", COLOR_TEXT_MUTED, 11, false), topMargin(2));
        switchRow.addView(switchTexts, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        switchAutoSync = new Switch(this);
        switchAutoSync.setOnCheckedChangeListener((buttonView, isChecked) -> {
            if (suppressSwitchCallback) return;
            SleepPrefs.setAutoSyncEnabled(this, isChecked);
            SleepSyncManager.scheduleOrCancelPeriodicWork(this);
            SleepPrefs.appendLog(this, isChecked ? "自動同期をONにしました" : "自動同期をOFFにしました");
            refreshLogs();
        });
        switchRow.addView(switchAutoSync);
        syncCard.addView(switchRow);

        tvLastSync = makeLabel("最終同期: まだありません", COLOR_TEXT_MUTED, 12, false);
        syncCard.addView(tvLastSync, topMargin(8));

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams btnRowLp = topMargin(12);

        btnSyncNow = makeButton("今すぐ検出・送信", COLOR_INDIGO, COLOR_TEXT_PRIMARY, 44, 0);
        LinearLayout.LayoutParams syncNowLp = new LinearLayout.LayoutParams(0, dp(44), 1f);
        syncNowLp.rightMargin = dp(6);
        btnSyncNow.setOnClickListener(v -> triggerSyncNow());
        btnRow.addView(btnSyncNow, syncNowLp);

        btnPingTest = makeButton("接続テスト", COLOR_SURFACE_INPUT, COLOR_EMERALD, 44, COLOR_BORDER_SUBTLE);
        LinearLayout.LayoutParams pingLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, dp(44));
        btnPingTest.setOnClickListener(v -> triggerPingTest());
        btnRow.addView(btnPingTest, pingLp);
        syncCard.addView(btnRow, btnRowLp);
        content.addView(syncCard, cardParams());

        // 72h preview card
        LinearLayout previewCard = makeCard();
        previewCard.addView(makeLabel("🛏️ 検出された睡眠候補（直近72時間）", COLOR_TEXT_PRIMARY, 14, true));
        tvPreviewEmpty = makeLabel("検出された睡眠候補はまだありません", COLOR_TEXT_MUTED, 12, false);
        previewCard.addView(tvPreviewEmpty, topMargin(8));
        previewContainer = new LinearLayout(this);
        previewContainer.setOrientation(LinearLayout.VERTICAL);
        previewCard.addView(previewContainer, topMargin(8));
        tvDiagnostics = makeLabel("", COLOR_TEXT_MUTED, 11, false);
        tvDiagnostics.setTypeface(Typeface.MONOSPACE);
        tvDiagnostics.setVisibility(View.GONE);
        previewCard.addView(tvDiagnostics, topMargin(8));
        content.addView(previewCard, cardParams());

        // Settings card
        LinearLayout settingsCard = makeCard();
        settingsCard.addView(makeLabel("⚙️ 連携・検出設定", COLOR_TEXT_PRIMARY, 14, true));
        tvTokenStatus = makeLabel("確認中...", COLOR_TEXT_MUTED, 12, true);
        settingsCard.addView(tvTokenStatus, topMargin(8));

        LinearLayout gridRow = new LinearLayout(this);
        gridRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams gridLp = topMargin(10);

        LinearLayout minCol = new LinearLayout(this);
        minCol.setOrientation(LinearLayout.VERTICAL);
        minCol.addView(makeLabel("最小睡眠時間（分）", COLOR_TEXT_MUTED, 11, false));
        etMinSleep = makeNumberInput();
        LinearLayout.LayoutParams etMinLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(42));
        etMinLp.topMargin = dp(4);
        minCol.addView(etMinSleep, etMinLp);
        LinearLayout.LayoutParams minColLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        minColLp.rightMargin = dp(6);
        gridRow.addView(minCol, minColLp);

        LinearLayout gapCol = new LinearLayout(this);
        gapCol.setOrientation(LinearLayout.VERTICAL);
        gapCol.addView(makeLabel("深夜結合間隔（分）", COLOR_TEXT_MUTED, 11, false));
        etMergeGap = makeNumberInput();
        LinearLayout.LayoutParams etGapLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(42));
        etGapLp.topMargin = dp(4);
        gapCol.addView(etMergeGap, etGapLp);
        LinearLayout.LayoutParams gapColLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        gapColLp.leftMargin = dp(6);
        gridRow.addView(gapCol, gapColLp);
        settingsCard.addView(gridRow, gridLp);

        settingsCard.addView(makeLabel("置いてから計測開始まで（分・0〜60）", COLOR_TEXT_MUTED, 11, false), topMargin(10));
        etStartDelay = makeNumberInput();
        LinearLayout.LayoutParams delayLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(42));
        delayLp.topMargin = dp(4);
        settingsCard.addView(etStartDelay, delayLp);

        settingsCard.addView(makeLabel("※ Web側の睡眠設定と自動同期されます（トークン手動入力不要）",
                COLOR_TEXT_MUTED, 10, false), topMargin(6));

        LinearLayout saveRow = new LinearLayout(this);
        saveRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams saveRowLp = topMargin(12);

        btnSaveSettings = makeButton("設定を保存", COLOR_INDIGO, COLOR_TEXT_PRIMARY, 42, 0);
        LinearLayout.LayoutParams saveLp = new LinearLayout.LayoutParams(0, dp(42), 1f);
        saveLp.rightMargin = dp(6);
        btnSaveSettings.setOnClickListener(v -> saveSettings());
        saveRow.addView(btnSaveSettings, saveLp);

        Button btnClear = makeButton("送信履歴リセット", COLOR_SURFACE_INPUT, COLOR_TEXT_MUTED, 42, COLOR_BORDER_SUBTLE);
        btnClear.setOnClickListener(v -> {
            SleepPrefs.clearSentSessions(this);
            SleepPrefs.appendLog(this, "送信済み履歴キャッシュをリセットしました");
            Toast.makeText(this, "送信済み履歴をリセットしました", Toast.LENGTH_SHORT).show();
            refreshAll();
        });
        saveRow.addView(btnClear, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, dp(42)));
        settingsCard.addView(saveRow, saveRowLp);
        content.addView(settingsCard, cardParams());

        // Logs card
        LinearLayout logsCard = makeCard();
        logsCard.addView(makeLabel("📋 動作ログ", COLOR_TEXT_PRIMARY, 14, true));
        tvLogs = makeLabel("ログはまだありません", COLOR_TEXT_MUTED, 11, false);
        tvLogs.setTypeface(Typeface.MONOSPACE);
        logsCard.addView(tvLogs, topMargin(8));
        content.addView(logsCard, cardParams());

        scroll.addView(content, new ScrollView.LayoutParams(
                ScrollView.LayoutParams.MATCH_PARENT, ScrollView.LayoutParams.WRAP_CONTENT));
        setContentView(scroll);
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
                Toast.makeText(this, "設定画面を開けませんでした", Toast.LENGTH_SHORT).show();
            }
        }
    }

    private void loadSettingsIntoViews() {
        etMinSleep.setText(String.valueOf(SleepPrefs.getMinSleepMinutes(this)));
        etMergeGap.setText(String.valueOf(SleepPrefs.getMergeGapMinutes(this)));
        etStartDelay.setText(String.valueOf(SleepPrefs.getStartDelayMinutes(this)));
        suppressSwitchCallback = true;
        switchAutoSync.setChecked(SleepPrefs.isAutoSyncEnabled(this));
        suppressSwitchCallback = false;
    }

    private int parseIntOr(String s, int fallback) {
        try {
            return Integer.parseInt(s.trim());
        } catch (Exception e) {
            return fallback;
        }
    }

    private void saveSettings() {
        int minSleep = parseIntOr(etMinSleep.getText().toString(), 120);
        int mergeGap = parseIntOr(etMergeGap.getText().toString(), 30);
        int startDelay = parseIntOr(etStartDelay.getText().toString(), 0);
        SleepPrefs.setMinSleepMinutes(this, minSleep);
        SleepPrefs.setMergeGapMinutes(this, mergeGap);
        SleepPrefs.setStartDelayMinutes(this, startDelay);
        SleepSyncManager.scheduleOrCancelPeriodicWork(this);
        refreshAll();

        String token = SleepPrefs.getToken(this);
        String endpoint = SleepPrefs.getEndpointUrl(this);
        if (token.isEmpty()) {
            SleepPrefs.appendLog(this, "設定を保存しました（端末内のみ）");
            Toast.makeText(this, "設定を保存しました", Toast.LENGTH_SHORT).show();
            refreshLogs();
            return;
        }
        btnSaveSettings.setEnabled(false);
        executor.execute(() -> {
            SleepApiClient.ApiCallResult res = SleepApiClient.updateConfig(
                    endpoint, token,
                    SleepPrefs.getMinSleepMinutes(this),
                    SleepPrefs.getMergeGapMinutes(this),
                    SleepPrefs.getStartDelayMinutes(this));
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                btnSaveSettings.setEnabled(true);
                String msg = res.ok
                        ? "設定を保存しWebへ同期しました"
                        : "端末に設定を保存しました（Web同期失敗: " + res.message + "）";
                SleepPrefs.appendLog(this, msg);
                Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
                refreshLogs();
            });
        });
    }

    private void triggerPingTest() {
        String token = SleepPrefs.getToken(this);
        String endpoint = SleepPrefs.getEndpointUrl(this);
        btnPingTest.setEnabled(false);
        executor.execute(() -> {
            SleepApiClient.ApiCallResult res = SleepApiClient.sendPing(endpoint, token);
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                btnPingTest.setEnabled(true);
                boolean configUpdated = false;
                if (res.ok && res.remoteConfig != null) {
                    configUpdated = SleepPrefs.applyRemoteConfig(this, res.remoteConfig);
                    loadSettingsIntoViews();
                }
                String msg;
                if (res.ok) {
                    if (configUpdated && res.remoteConfig != null) {
                        msg = "接続テスト成功（Web設定を反映: 最小" + res.remoteConfig.minAutoMinutes
                                + "分 / 結合" + res.remoteConfig.mergeGapMinutes
                                + "分 / 開始待機" + res.remoteConfig.startDelayMinutes + "分）";
                    } else {
                        msg = "接続テスト成功（DUMPへ疎通しました）";
                    }
                } else {
                    msg = "接続テスト失敗: " + res.message;
                }
                SleepPrefs.appendLog(this, msg);
                Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
                refreshAll();
            });
        });
    }

    private void triggerSyncNow() {
        btnSyncNow.setEnabled(false);
        btnSyncNow.setText("検出・送信中...");
        executor.execute(() -> {
            SleepSyncManager.SyncSummary summary = SleepSyncManager.syncNow(getApplicationContext(), false);
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                btnSyncNow.setEnabled(true);
                btnSyncNow.setText("今すぐ検出・送信");
                loadSettingsIntoViews();
                Toast.makeText(this, summary.message, Toast.LENGTH_SHORT).show();
                refreshAll();
            });
        });
    }

    private void fetchRemoteConfigIfConfigured() {
        if (isFetchingRemoteConfig) return;
        String token = SleepPrefs.getToken(this);
        if (token.isEmpty()) return;
        String endpoint = SleepPrefs.getEndpointUrl(this);
        isFetchingRemoteConfig = true;
        executor.execute(() -> {
            try {
                SleepApiClient.ApiCallResult res = SleepApiClient.fetchConfig(endpoint, token);
                if (res.ok && res.remoteConfig != null) {
                    runOnUiThread(() -> {
                        if (isFinishing() || isDestroyed()) return;
                        if (SleepPrefs.applyRemoteConfig(this, res.remoteConfig)) {
                            SleepPrefs.appendLog(this,
                                    "Web設定を自動反映: 最小" + res.remoteConfig.minAutoMinutes
                                            + "分 / 結合" + res.remoteConfig.mergeGapMinutes
                                            + "分 / 開始待機" + res.remoteConfig.startDelayMinutes + "分");
                            if (!etMinSleep.hasFocus() && !etMergeGap.hasFocus() && !etStartDelay.hasFocus()) {
                                loadSettingsIntoViews();
                            }
                            refreshPreviewList();
                            refreshLogs();
                        }
                    });
                }
            } finally {
                isFetchingRemoteConfig = false;
            }
        });
    }

    private void refreshAll() {
        boolean hasToken = !SleepPrefs.getToken(this).isEmpty();
        tvTokenStatus.setText(hasToken ? "✓ DUMPアカウントと自動連携済み" : "未連携（DUMPでログインしてください）");
        tvTokenStatus.setTextColor(hasToken ? COLOR_EMERALD : COLOR_AMBER);
        refreshPermissionCard();
        refreshSyncSummary();
        refreshPreviewList();
        refreshLogs();
    }

    private void refreshPermissionCard() {
        boolean granted = SleepUsageDetector.hasUsageStatsPermission(this);
        if (granted) {
            tvPermissionStatus.setText("✓ 使用状況へのアクセスが許可されています");
            tvPermissionStatus.setTextColor(COLOR_EMERALD);
            btnGrantPermission.setVisibility(View.GONE);
        } else {
            tvPermissionStatus.setText("未許可です。下のボタンから「DUMP」を探して許可をONにしてください。");
            tvPermissionStatus.setTextColor(COLOR_AMBER);
            btnGrantPermission.setVisibility(View.VISIBLE);
        }
    }

    private void refreshSyncSummary() {
        long at = SleepPrefs.getLastSyncAt(this);
        String msg = SleepPrefs.getLastSyncMessage(this);
        if (at > 0L) {
            String timeStr = Instant.ofEpochMilli(at).atZone(jstZone).format(spanFmt);
            tvLastSync.setText("最終同期 (" + timeStr + "): " + msg);
        } else {
            tvLastSync.setText("最終同期: まだありません");
        }
    }

    private void refreshPreviewList() {
        previewContainer.removeAllViews();
        if (!SleepUsageDetector.hasUsageStatsPermission(this)) {
            tvPreviewEmpty.setText("権限を許可すると、直近72時間の睡眠候補が表示されます");
            tvPreviewEmpty.setVisibility(View.VISIBLE);
            tvDiagnostics.setText("");
            tvDiagnostics.setVisibility(View.GONE);
            return;
        }
        int minSleep = SleepPrefs.getMinSleepMinutes(this);
        int mergeGap = SleepPrefs.getMergeGapMinutes(this);
        int startDelay = SleepPrefs.getStartDelayMinutes(this);
        SleepUsageDetector.SleepDetectionDiagnostics diag = SleepUsageDetector.detectWithDiagnostics(
                this, 72, minSleep, mergeGap, startDelay, 1);

        StringBuilder diagText = new StringBuilder();
        diagText.append("OS履歴(72h): 画面オフ ").append(diag.screenOffEvents)
                .append(" / オン ").append(diag.screenOnEvents)
                .append(" / 解除 ").append(diag.unlockEvents);
        if (diag.screenOffEvents == 0) {
            diagText.append("\n※ OSから画面オフ履歴が取得できていません（権限または端末仕様を確認してください）");
        } else if (diag.sessions.isEmpty() && !diag.candidates.isEmpty()) {
            int limit = Math.min(3, diag.candidates.size());
            for (int i = 0; i < limit; i++) {
                SleepUsageDetector.ScreenOffCandidate c = diag.candidates.get(i);
                String startStr = Instant.ofEpochMilli(c.startMs).atZone(jstZone).format(spanFmt);
                String endStr = Instant.ofEpochMilli(c.endMs).atZone(jstZone).format(spanFmt);
                String reason = !c.passedMinSleep ? " [最小" + minSleep + "分未満]" : " [直近終了]";
                diagText.append("\n").append(startStr).append("→").append(endStr)
                        .append(" (").append(c.durationMinutes).append("分・覚醒").append(c.awakeMinutes).append("分)")
                        .append(reason);
            }
        }
        tvDiagnostics.setText(diagText.toString());
        tvDiagnostics.setVisibility(View.VISIBLE);

        List<SleepUsageDetector.DetectedSleepSession> sessions = diag.sessions;
        if (sessions.isEmpty()) {
            tvPreviewEmpty.setText("条件に合う睡眠候補はまだありません（最小 " + minSleep + "分以上）");
            tvPreviewEmpty.setVisibility(View.VISIBLE);
            return;
        }
        tvPreviewEmpty.setVisibility(View.GONE);
        int limit = Math.min(10, sessions.size());
        for (int i = 0; i < limit; i++) {
            SleepUsageDetector.DetectedSleepSession s = sessions.get(i);
            String startStr = Instant.ofEpochMilli(s.startMs).atZone(jstZone).format(spanFmt);
            String endStr = Instant.ofEpochMilli(s.endMs).atZone(jstZone).format(spanFmt);
            int durH = s.durationMinutes / 60;
            int durM = s.durationMinutes % 60;
            boolean sent = SleepPrefs.isSessionSent(this, s.startMs, s.endMs);
            String awakeNote = s.awakeMinutes > 0 ? " / 覚醒" + s.awakeMinutes + "m" : "";
            String statusTag = sent ? " [送信済]" : " [未送信]";
            String line = String.format(Locale.ROOT, "%s → %s  (%dh%02dm%s)%s",
                    startStr, endStr, durH, durM, awakeNote, statusTag);
            TextView row = makeLabel(line, sent ? COLOR_EMERALD : COLOR_TEXT_PRIMARY, 12, false);
            row.setPadding(0, dp(3), 0, dp(3));
            previewContainer.addView(row);
        }
    }

    private void refreshLogs() {
        List<String> logs = SleepPrefs.getLogs(this);
        if (logs.isEmpty()) {
            tvLogs.setText("ログはまだありません");
        } else {
            tvLogs.setText(String.join("\n", logs));
        }
    }
}
