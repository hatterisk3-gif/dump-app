package dev.dumpapp.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class DumpVoiceActivity extends Activity {
    private static final int REQ_RECORD_AUDIO = 201;
    private static final int REQ_FALLBACK_SPEECH = 202;

    private static final int COLOR_BG_CARD = 0xFF111621;
    private static final int COLOR_SURFACE_INPUT = 0xFF0C1019;
    private static final int COLOR_BORDER_SUBTLE = 0xFF2A3346;
    private static final int COLOR_INDIGO = 0xFF6366F1;
    private static final int COLOR_INDIGO_LIGHT = 0xFF818CF8;
    private static final int COLOR_EMERALD = 0xFF10B981;
    private static final int COLOR_AMBER = 0xFFF59E0B;
    private static final int COLOR_ROSE = 0xFFF43F5E;
    private static final int COLOR_TEXT_PRIMARY = 0xFFEEF2F7;
    private static final int COLOR_TEXT_MUTED = 0xFF9AA7BC;
    private static final int COLOR_TEXT_DARK = 0xFF0B0E14;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private LinearLayout cardMissingToken;
    private TextView tvVoiceToday;
    private TextView tvVoiceStatus;
    private TextView tvVoiceEngineBadge;
    private EditText etVoiceText;
    private Button btnVoiceMic;
    private Button btnVoiceParse;
    private TextView tvVoicePreviewHeader;
    private ScrollView svVoicePreview;
    private LinearLayout voicePreviewContainer;
    private Button btnVoiceCommit;

    private SpeechRecognizer speechRecognizer;
    private boolean isListening;
    private boolean listeningWanted;
    private boolean isBusy;
    private String committedVoiceText = "";
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable restartListenRunnable = this::startListeningSession;
    private List<AssistantApiClient.ParsedAssistantAction> parsedActions = Collections.emptyList();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        buildUi();
        handleLaunchIntent(getIntent());
    }

    @Override
    protected void onResume() {
        super.onResume();
        updateTodayLabel();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleLaunchIntent(intent);
    }

    @Override
    protected void onDestroy() {
        stopVoiceCapture();
        mainHandler.removeCallbacks(restartListenRunnable);
        if (speechRecognizer != null) {
            try {
                speechRecognizer.destroy();
            } catch (Exception ignored) {
            }
            speechRecognizer = null;
        }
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
        if (strokeDp > 0) {
            d.setStroke(dp(strokeDp), strokeColor);
        }
        return d;
    }

    private Button makeButton(String text, int bgColor, int textColor, int heightDp, int strokeColor) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextColor(textColor);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        b.setTypeface(null, Typeface.BOLD);
        b.setBackground(rounded(bgColor, 12, strokeColor, strokeColor != 0 ? 1 : 0));
        b.setMinHeight(0);
        b.setMinimumHeight(0);
        b.setPadding(dp(12), 0, dp(12), 0);
        b.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(heightDp)));
        return b;
    }

    @SuppressWarnings("deprecation")
    private void buildUi() {
        FrameLayout backdrop = new FrameLayout(this);
        backdrop.setBackgroundColor(0x00000000);
        backdrop.setOnClickListener(v -> finish());
        backdrop.setOnApplyWindowInsetsListener((v, insets) -> {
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

        LinearLayout sheet = new LinearLayout(this);
        sheet.setOrientation(LinearLayout.VERTICAL);
        sheet.setBackground(rounded(COLOR_BG_CARD, 20, COLOR_BORDER_SUBTLE, 1));
        sheet.setPadding(dp(16), dp(14), dp(16), dp(16));
        sheet.setClickable(true);
        sheet.setFocusable(true);
        FrameLayout.LayoutParams sheetLp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        sheetLp.setMargins(dp(12), dp(12), dp(12), dp(12));
        backdrop.addView(sheet, sheetLp);

        // Header
        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);

        TextView title = new TextView(this);
        title.setText("🎙️ DUMP記録");
        title.setTextColor(COLOR_TEXT_PRIMARY);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        title.setTypeface(null, Typeface.BOLD);
        titleCol.addView(title);

        tvVoiceToday = new TextView(this);
        tvVoiceToday.setTextColor(0xFF67E8F9);
        tvVoiceToday.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        tvVoiceToday.setTypeface(null, Typeface.BOLD);
        LinearLayout.LayoutParams todayLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        todayLp.topMargin = dp(2);
        titleCol.addView(tvVoiceToday, todayLp);
        updateTodayLabel();

        header.addView(titleCol, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        tvVoiceEngineBadge = new TextView(this);
        tvVoiceEngineBadge.setTextColor(COLOR_INDIGO_LIGHT);
        tvVoiceEngineBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        tvVoiceEngineBadge.setTypeface(null, Typeface.BOLD);
        tvVoiceEngineBadge.setBackground(rounded(COLOR_SURFACE_INPUT, 8, COLOR_BORDER_SUBTLE, 1));
        tvVoiceEngineBadge.setPadding(dp(8), dp(3), dp(8), dp(3));
        tvVoiceEngineBadge.setVisibility(View.GONE);
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        badgeLp.rightMargin = dp(8);
        header.addView(tvVoiceEngineBadge, badgeLp);

        Button btnClose = new Button(this);
        btnClose.setText("✕");
        btnClose.setTextColor(COLOR_TEXT_MUTED);
        btnClose.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        btnClose.setBackgroundColor(0x00000000);
        btnClose.setPadding(0, 0, 0, 0);
        btnClose.setMinWidth(0);
        btnClose.setMinimumWidth(0);
        btnClose.setMinHeight(0);
        btnClose.setMinimumHeight(0);
        btnClose.setOnClickListener(v -> finish());
        header.addView(btnClose, new LinearLayout.LayoutParams(dp(40), dp(40)));
        sheet.addView(header);

        // Missing token banner
        cardMissingToken = new LinearLayout(this);
        cardMissingToken.setOrientation(LinearLayout.VERTICAL);
        cardMissingToken.setBackground(rounded(COLOR_SURFACE_INPUT, 12, COLOR_BORDER_SUBTLE, 1));
        cardMissingToken.setPadding(dp(12), dp(12), dp(12), dp(12));
        cardMissingToken.setVisibility(View.GONE);
        LinearLayout.LayoutParams missLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        missLp.topMargin = dp(10);

        TextView tvMissing = new TextView(this);
        tvMissing.setText("⚠️ DUMPアカウントの連携情報がまだ同期されていません。DUMPを開いてログインしてください。");
        tvMissing.setTextColor(COLOR_AMBER);
        tvMissing.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        cardMissingToken.addView(tvMissing);

        Button btnOpenDump = makeButton("DUMPを開く", COLOR_INDIGO, COLOR_TEXT_PRIMARY, 40, 0);
        LinearLayout.LayoutParams openLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(40));
        openLp.topMargin = dp(8);
        btnOpenDump.setOnClickListener(v -> {
            Intent i = new Intent(this, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            startActivity(i);
            finish();
        });
        cardMissingToken.addView(btnOpenDump, openLp);
        sheet.addView(cardMissingToken, missLp);

        // Status
        tvVoiceStatus = new TextView(this);
        tvVoiceStatus.setText("話しかけるか入力して解析してください");
        tvVoiceStatus.setTextColor(COLOR_TEXT_MUTED);
        tvVoiceStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        LinearLayout.LayoutParams statusLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        statusLp.topMargin = dp(6);
        sheet.addView(tvVoiceStatus, statusLp);

        // Text input
        etVoiceText = new EditText(this);
        etVoiceText.setHint("例: プロテインとビタミンC飲んだ。昼にパスタとコーヒー。買い物リストに卵追加。");
        etVoiceText.setHintTextColor(COLOR_TEXT_MUTED);
        etVoiceText.setTextColor(COLOR_TEXT_PRIMARY);
        etVoiceText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        etVoiceText.setBackground(rounded(COLOR_SURFACE_INPUT, 12, COLOR_BORDER_SUBTLE, 1));
        etVoiceText.setGravity(Gravity.TOP | Gravity.START);
        etVoiceText.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE
                | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        etVoiceText.setMinLines(3);
        etVoiceText.setMaxLines(5);
        etVoiceText.setPadding(dp(12), dp(12), dp(12), dp(12));
        LinearLayout.LayoutParams etLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        etLp.topMargin = dp(8);
        sheet.addView(etVoiceText, etLp);

        // Mic & Parse controls
        LinearLayout controls = new LinearLayout(this);
        controls.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams ctrlLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        ctrlLp.topMargin = dp(10);

        btnVoiceMic = makeButton("🎙️ 話す", COLOR_INDIGO, COLOR_TEXT_PRIMARY, 44, 0);
        LinearLayout.LayoutParams micLp = new LinearLayout.LayoutParams(0, dp(44), 1f);
        micLp.rightMargin = dp(6);
        btnVoiceMic.setOnClickListener(v -> {
            if (isListening) stopVoiceCapture();
            else requestAndStartVoice();
        });
        controls.addView(btnVoiceMic, micLp);

        btnVoiceParse = makeButton("✨ 解析する", COLOR_SURFACE_INPUT, COLOR_TEXT_PRIMARY, 44, COLOR_BORDER_SUBTLE);
        LinearLayout.LayoutParams parseLp = new LinearLayout.LayoutParams(0, dp(44), 1f);
        parseLp.leftMargin = dp(6);
        btnVoiceParse.setOnClickListener(v -> {
            stopVoiceCapture();
            parseCurrentText();
        });
        controls.addView(btnVoiceParse, parseLp);
        sheet.addView(controls, ctrlLp);

        // Preview header + scroll
        tvVoicePreviewHeader = new TextView(this);
        tvVoicePreviewHeader.setText("振り分けプレビュー（確認して保存）");
        tvVoicePreviewHeader.setTextColor(COLOR_TEXT_MUTED);
        tvVoicePreviewHeader.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        tvVoicePreviewHeader.setTypeface(null, Typeface.BOLD);
        tvVoicePreviewHeader.setVisibility(View.GONE);
        LinearLayout.LayoutParams phLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        phLp.topMargin = dp(12);
        sheet.addView(tvVoicePreviewHeader, phLp);

        svVoicePreview = new ScrollView(this);
        svVoicePreview.setVisibility(View.GONE);
        voicePreviewContainer = new LinearLayout(this);
        voicePreviewContainer.setOrientation(LinearLayout.VERTICAL);
        svVoicePreview.addView(voicePreviewContainer, new ScrollView.LayoutParams(
                ScrollView.LayoutParams.MATCH_PARENT, ScrollView.LayoutParams.WRAP_CONTENT));
        LinearLayout.LayoutParams svLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(200));
        svLp.topMargin = dp(6);
        sheet.addView(svVoicePreview, svLp);

        // Footer
        LinearLayout footer = new LinearLayout(this);
        footer.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams footerLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        footerLp.topMargin = dp(12);

        Button btnCancel = makeButton("キャンセル", COLOR_SURFACE_INPUT, COLOR_TEXT_MUTED, 44, COLOR_BORDER_SUBTLE);
        LinearLayout.LayoutParams cancelLp = new LinearLayout.LayoutParams(0, dp(44), 1f);
        cancelLp.rightMargin = dp(6);
        btnCancel.setOnClickListener(v -> finish());
        footer.addView(btnCancel, cancelLp);

        btnVoiceCommit = makeButton("💾 保存する", COLOR_EMERALD, COLOR_TEXT_DARK, 44, 0);
        btnVoiceCommit.setEnabled(false);
        btnVoiceCommit.setAlpha(0.45f);
        LinearLayout.LayoutParams commitLp = new LinearLayout.LayoutParams(0, dp(44), 1.4f);
        commitLp.leftMargin = dp(6);
        btnVoiceCommit.setOnClickListener(v -> commitSelectedActions());
        footer.addView(btnVoiceCommit, commitLp);
        sheet.addView(footer, footerLp);

        setContentView(backdrop);
    }

    private void updateTodayLabel() {
        if (tvVoiceToday == null) return;
        LocalDate today = LocalDate.now();
        String[] jpWeekdays = {"月", "火", "水", "木", "金", "土", "日"};
        DayOfWeek dow = today.getDayOfWeek();
        String w = jpWeekdays[dow.getValue() - 1];
        tvVoiceToday.setText("📅 今日: " + today.getYear() + "年" + today.getMonthValue() + "月"
                + today.getDayOfMonth() + "日 (" + w + ")");
    }

    private void clearInputAndPreview() {
        if (etVoiceText != null) etVoiceText.setText("");
        committedVoiceText = "";
        parsedActions = Collections.emptyList();
        if (tvVoiceEngineBadge != null) tvVoiceEngineBadge.setVisibility(View.GONE);
        if (voicePreviewContainer != null) voicePreviewContainer.removeAllViews();
        if (tvVoicePreviewHeader != null) tvVoicePreviewHeader.setVisibility(View.GONE);
        if (svVoicePreview != null) svVoicePreview.setVisibility(View.GONE);
        if (btnVoiceCommit != null) updateCommitButtonState();
    }

    private void handleLaunchIntent(Intent intent) {
        updateTodayLabel();
        String token = SleepPrefs.getToken(this);
        if (token.isEmpty()) {
            cardMissingToken.setVisibility(View.VISIBLE);
            btnVoiceMic.setEnabled(false);
            btnVoiceParse.setEnabled(false);
            btnVoiceMic.setAlpha(0.45f);
            btnVoiceParse.setAlpha(0.45f);
            setStatus("先にDUMPを開いてログイン・同期してください。", COLOR_AMBER);
            return;
        }
        cardMissingToken.setVisibility(View.GONE);
        btnVoiceMic.setEnabled(true);
        btnVoiceParse.setEnabled(true);
        btnVoiceMic.setAlpha(1f);
        btnVoiceParse.setAlpha(1f);

        Uri uri = intent == null ? null : intent.getData();
        String initialText = "";
        if (uri != null) {
            String t = uri.getQueryParameter("text");
            if (t == null || t.trim().isEmpty()) t = uri.getQueryParameter("q");
            if (t != null) initialText = t.trim();
        }
        if (initialText.isEmpty() && intent != null) {
            String extra = intent.getStringExtra("text");
            if (extra != null) initialText = extra.trim();
        }

        boolean autoMic = true;
        if (intent != null && intent.hasExtra("autoMic")) {
            autoMic = intent.getBooleanExtra("autoMic", true);
        } else if (uri != null) {
            String autoMicParam = uri.getQueryParameter("autoMic");
            if ("0".equals(autoMicParam) || "false".equalsIgnoreCase(autoMicParam)) {
                autoMic = false;
            }
        }

        if (!initialText.isEmpty()) {
            etVoiceText.setText(initialText);
            etVoiceText.setSelection(initialText.length());
            committedVoiceText = initialText;
            if (autoMic) {
                requestAndStartVoice();
            } else {
                setStatus("内容を確認して「解析する」を押してください", COLOR_TEXT_MUTED);
            }
        } else {
            clearInputAndPreview();
            if (autoMic) {
                requestAndStartVoice();
            }
        }
    }

    private void requestAndStartVoice() {
        if (SleepPrefs.getToken(this).isEmpty()) return;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            startVoiceCapture();
        } else {
            requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, REQ_RECORD_AUDIO);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_RECORD_AUDIO) return;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            startVoiceCapture();
        } else {
            setStatus("マイク権限が未許可です。音声の代わりに文字入力も使えます。", COLOR_AMBER);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_FALLBACK_SPEECH || resultCode != RESULT_OK || data == null) return;
        ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        if (matches != null && !matches.isEmpty()) {
            String text = matches.get(0);
            if (text != null && !text.trim().isEmpty()) {
                String current = etVoiceText.getText() == null ? "" : etVoiceText.getText().toString().trim();
                String combined = appendVoiceText(current, text.trim());
                committedVoiceText = combined;
                showVoiceText(combined);
                setStatus("内容を確認して「解析する」を押してください", COLOR_TEXT_MUTED);
            }
        }
    }

    private void startVoiceCapture() {
        if (isBusy) return;
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ja-JP");
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "DUMPに記録する内容を話してください");
            try {
                startActivityForResult(intent, REQ_FALLBACK_SPEECH);
            } catch (ActivityNotFoundException | SecurityException e) {
                setStatus("音声認識サービスが利用できません。テキストを入力してください。", COLOR_AMBER);
            }
            return;
        }

        listeningWanted = true;
        committedVoiceText = etVoiceText.getText() == null ? "" : etVoiceText.getText().toString().trim();
        ensureSpeechRecognizer();
        startListeningSession();
    }

    private void ensureSpeechRecognizer() {
        if (speechRecognizer != null) return;
        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
        speechRecognizer.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(Bundle params) {
                isListening = true;
                updateMicButtonUI();
                setStatus("🎙️ 聴き取り中… そのまま話してください", COLOR_INDIGO_LIGHT);
            }

            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float rmsdB) {}
            @Override public void onBufferReceived(byte[] buffer) {}

            @Override public void onEndOfSpeech() {
                if (listeningWanted) {
                    setStatus("🎙️ 聴き取り中… そのまま話してください", COLOR_INDIGO_LIGHT);
                } else {
                    setStatus("文字起こしを確定中…", COLOR_TEXT_MUTED);
                }
            }

            @Override public void onError(int error) {
                isListening = false;
                if (!listeningWanted) {
                    updateMicButtonUI();
                    if (committedVoiceText != null && !committedVoiceText.isEmpty()) {
                        setStatus("内容を確認して「解析する」を押してください", COLOR_TEXT_MUTED);
                    }
                    return;
                }
                if (error == SpeechRecognizer.ERROR_NO_MATCH
                        || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                        || error == SpeechRecognizer.ERROR_CLIENT
                        || error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) {
                    scheduleListenRestart();
                    return;
                }
                listeningWanted = false;
                updateMicButtonUI();
                String msg;
                if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                    msg = "音声を認識できませんでした。もう一度押すか文字入力してください。";
                } else if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                    msg = "マイク権限が必要です。";
                } else if (error == SpeechRecognizer.ERROR_NETWORK
                        || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) {
                    msg = "音声認識のネットワークエラーです。";
                } else {
                    msg = "音声認識エラー (" + error + ")";
                }
                setStatus(msg, COLOR_AMBER);
            }

            @Override public void onPartialResults(Bundle partialResults) {
                ArrayList<String> list = partialResults == null
                        ? null : partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (list != null && !list.isEmpty() && list.get(0) != null) {
                    String partial = list.get(0).trim();
                    if (!partial.isEmpty()) {
                        showVoiceText(appendVoiceText(committedVoiceText, partial));
                    }
                }
            }

            @Override public void onResults(Bundle results) {
                isListening = false;
                ArrayList<String> list = results == null
                        ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                String text = (list != null && !list.isEmpty() && list.get(0) != null)
                        ? list.get(0).trim() : "";
                if (!text.isEmpty()) {
                    committedVoiceText = appendVoiceText(committedVoiceText, text);
                    showVoiceText(committedVoiceText);
                } else if (etVoiceText != null) {
                    String displayed = etVoiceText.getText() == null ? "" : etVoiceText.getText().toString().trim();
                    if (!displayed.isEmpty()) committedVoiceText = displayed;
                }
                if (listeningWanted) {
                    scheduleListenRestart();
                    return;
                }
                updateMicButtonUI();
                if (committedVoiceText.isEmpty()) {
                    setStatus("認識結果が空でした。もう一度お試しください。", COLOR_AMBER);
                } else {
                    setStatus("内容を確認して「解析する」を押してください", COLOR_TEXT_MUTED);
                }
            }

            @Override public void onEvent(int eventType, Bundle params) {}
        });
    }

    private void startListeningSession() {
        if (!listeningWanted) return;
        if (speechRecognizer == null) ensureSpeechRecognizer();
        Intent recIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        recIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        recIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ja-JP");
        recIntent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        recIntent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        recIntent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 4000);
        recIntent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 3500);
        recIntent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 20000);
        try {
            speechRecognizer.startListening(recIntent);
            isListening = true;
            updateMicButtonUI();
        } catch (Exception e) {
            if (listeningWanted) {
                scheduleListenRestart();
                return;
            }
            isListening = false;
            updateMicButtonUI();
            setStatus("音声認識を開始できませんでした。", COLOR_ROSE);
        }
    }

    private void scheduleListenRestart() {
        if (!listeningWanted) return;
        isListening = true;
        updateMicButtonUI();
        mainHandler.removeCallbacks(restartListenRunnable);
        mainHandler.postDelayed(restartListenRunnable, 220);
    }

    private String appendVoiceText(String base, String extra) {
        String a = base == null ? "" : base.trim();
        String b = extra == null ? "" : extra.trim();
        if (a.isEmpty()) return b;
        if (b.isEmpty()) return a;
        return a + b;
    }

    private void showVoiceText(String text) {
        if (etVoiceText == null) return;
        String clean = text == null ? "" : text;
        etVoiceText.setText(clean);
        etVoiceText.setSelection(clean.length());
    }

    private void stopVoiceCapture() {
        listeningWanted = false;
        mainHandler.removeCallbacks(restartListenRunnable);
        if (isListening && speechRecognizer != null) {
            try {
                speechRecognizer.stopListening();
            } catch (Exception ignored) {
            }
        }
        isListening = false;
        if (btnVoiceMic != null) updateMicButtonUI();
    }

    private void updateMicButtonUI() {
        if (isListening || listeningWanted) {
            btnVoiceMic.setText("⏹ 停止");
            btnVoiceMic.setBackground(rounded(COLOR_ROSE, 12, 0, 0));
        } else {
            btnVoiceMic.setText("🎙️ 話す");
            btnVoiceMic.setBackground(rounded(COLOR_INDIGO, 12, 0, 0));
        }
    }

    private void parseCurrentText() {
        String text = etVoiceText.getText().toString().trim();
        if (text.isEmpty()) {
            setStatus("記録したい内容を入力するか話しかけてください。", COLOR_AMBER);
            return;
        }
        String token = SleepPrefs.getToken(this);
        String endpoint = SleepPrefs.getEndpointUrl(this);
        if (token.isEmpty()) return;

        isBusy = true;
        btnVoiceParse.setEnabled(false);
        btnVoiceCommit.setEnabled(false);
        updateCommitButtonState();
        setStatus("✨ 記録内容を解析中…", COLOR_INDIGO_LIGHT);

        executor.execute(() -> {
            AssistantApiClient.AssistantParseResult res = AssistantApiClient.parse(endpoint, token, text);
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                try {
                    if (!res.ok) {
                        setStatus("✕ 解析失敗: " + res.error, COLOR_ROSE);
                        return;
                    }
                    parsedActions = res.actions;
                    tvVoiceEngineBadge.setText("gemini".equals(res.engine) ? "✨ Gemini AI" : "⚡ ルール解析");
                    tvVoiceEngineBadge.setVisibility(View.VISIBLE);
                    renderPreviewCards();
                    if (parsedActions.isEmpty()) {
                        setStatus("記録候補が見つかりませんでした。表現を変えてお試しください。", COLOR_AMBER);
                    } else {
                        setStatus("✓ " + parsedActions.size() + "件の候補を抽出しました。確認して保存してください。", COLOR_EMERALD);
                    }
                } finally {
                    isBusy = false;
                    btnVoiceParse.setEnabled(true);
                    updateCommitButtonState();
                }
            });
        });
    }

    private String typeBadgeLabel(String type) {
        if ("supple".equals(type)) return "💊 サプリ";
        if ("meal".equals(type)) return "🍽️ 食事・飲料";
        if ("inbox".equals(type)) return "📥 DUMP";
        if ("checklist".equals(type)) return "✅ リスト";
        if ("workout".equals(type)) return "💪 筋トレ";
        if ("housework".equals(type)) return "🧹 家事";
        if ("sleep".equals(type)) return "🌙 睡眠";
        return "📝 メモ";
    }

    private void renderPreviewCards() {
        voicePreviewContainer.removeAllViews();
        if (parsedActions.isEmpty()) {
            tvVoicePreviewHeader.setVisibility(View.GONE);
            svVoicePreview.setVisibility(View.GONE);
            updateCommitButtonState();
            return;
        }
        tvVoicePreviewHeader.setVisibility(View.VISIBLE);
        svVoicePreview.setVisibility(View.VISIBLE);

        for (AssistantApiClient.ParsedAssistantAction action : parsedActions) {
            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setBackground(rounded(COLOR_SURFACE_INPUT, 10, COLOR_BORDER_SUBTLE, 1));
            card.setPadding(dp(10), dp(8), dp(10), dp(8));
            LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            cardLp.bottomMargin = dp(6);

            CheckBox cb = new CheckBox(this);
            cb.setChecked(action.selected);
            cb.setText(typeBadgeLabel(action.type) + "  " + action.summary);
            cb.setTextColor(COLOR_TEXT_PRIMARY);
            cb.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            cb.setOnCheckedChangeListener((buttonView, checked) -> {
                action.selected = checked;
                updateCommitButtonState();
            });
            card.addView(cb);

            if (action.detail != null && !action.detail.trim().isEmpty()) {
                TextView detailView = new TextView(this);
                detailView.setText(action.detail);
                detailView.setTextColor(COLOR_TEXT_MUTED);
                detailView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
                detailView.setPadding(dp(32), dp(2), 0, 0);
                card.addView(detailView);
            }

            voicePreviewContainer.addView(card, cardLp);
        }
        updateCommitButtonState();
    }

    private void updateCommitButtonState() {
        int count = 0;
        for (AssistantApiClient.ParsedAssistantAction a : parsedActions) {
            if (a != null && a.selected) count++;
        }
        boolean enabled = !isBusy && count > 0;
        btnVoiceCommit.setEnabled(enabled);
        btnVoiceCommit.setAlpha(enabled ? 1f : 0.45f);
        btnVoiceCommit.setText(count > 0 ? "💾 保存する (" + count + "件)" : "💾 保存する");
    }

    private void commitSelectedActions() {
        List<AssistantApiClient.ParsedAssistantAction> selected = new ArrayList<>();
        for (AssistantApiClient.ParsedAssistantAction a : parsedActions) {
            if (a != null && a.selected) selected.add(a);
        }
        if (selected.isEmpty()) return;
        String token = SleepPrefs.getToken(this);
        String endpoint = SleepPrefs.getEndpointUrl(this);
        if (token.isEmpty()) return;

        isBusy = true;
        btnVoiceCommit.setEnabled(false);
        btnVoiceParse.setEnabled(false);
        updateCommitButtonState();
        setStatus("💾 DUMPへ保存中…", COLOR_INDIGO_LIGHT);

        executor.execute(() -> {
            AssistantApiClient.AssistantCommitResult res =
                    AssistantApiClient.commit(endpoint, token, selected);
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                try {
                    if (!res.ok) {
                        setStatus("✕ 保存失敗: " + res.error, COLOR_ROSE);
                        return;
                    }
                    SleepPrefs.markVoiceCommitNow(this);
                    SleepPrefs.appendLog(this, "音声記録: " + res.savedCount + "件保存");
                    Toast.makeText(this, "✓ " + res.savedCount + "件をDUMPに保存しました", Toast.LENGTH_SHORT).show();
                    clearInputAndPreview();
                    finish();
                } finally {
                    isBusy = false;
                    btnVoiceParse.setEnabled(true);
                    updateCommitButtonState();
                }
            });
        });
    }

    private void setStatus(String text, int color) {
        tvVoiceStatus.setText(text);
        tvVoiceStatus.setTextColor(color);
    }
}
