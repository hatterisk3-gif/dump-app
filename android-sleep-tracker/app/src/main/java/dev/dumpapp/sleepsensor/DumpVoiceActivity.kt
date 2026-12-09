package dev.dumpapp.sleepsensor

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.View
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.google.android.material.button.MaterialButton
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class DumpVoiceActivity : AppCompatActivity() {

    private val uiScope = CoroutineScope(Dispatchers.Main + SupervisorJob())

    private lateinit var cardMissingToken: LinearLayout
    private lateinit var btnOpenMainSettings: MaterialButton
    private lateinit var tvVoiceStatus: TextView
    private lateinit var tvVoiceEngineBadge: TextView
    private lateinit var etVoiceText: EditText
    private lateinit var btnVoiceMic: MaterialButton
    private lateinit var btnVoiceParse: MaterialButton
    private lateinit var tvVoicePreviewHeader: TextView
    private lateinit var svVoicePreview: ScrollView
    private lateinit var voicePreviewContainer: LinearLayout
    private lateinit var btnVoiceCommit: MaterialButton

    private var speechRecognizer: SpeechRecognizer? = null
    private var isListening = false
    private var isBusy = false
    private var parsedActions: List<ParsedAssistantAction> = emptyList()

    private val audioPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            startVoiceCapture()
        } else {
            setStatus("マイク権限が未許可です。音声の代わりに文字入力も使えます。", R.color.accent_amber)
        }
    }

    private val fallbackSpeechLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { res ->
        if (res.resultCode == Activity.RESULT_OK) {
            val matches = res.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
            val text = matches?.firstOrNull()?.trim().orEmpty()
            if (text.isNotEmpty()) {
                etVoiceText.setText(text)
                etVoiceText.setSelection(text.length)
                parseCurrentText()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_dump_voice)

        cardMissingToken = findViewById(R.id.cardMissingToken)
        btnOpenMainSettings = findViewById(R.id.btnOpenMainSettings)
        tvVoiceStatus = findViewById(R.id.tvVoiceStatus)
        tvVoiceEngineBadge = findViewById(R.id.tvVoiceEngineBadge)
        etVoiceText = findViewById(R.id.etVoiceText)
        btnVoiceMic = findViewById(R.id.btnVoiceMic)
        btnVoiceParse = findViewById(R.id.btnVoiceParse)
        tvVoicePreviewHeader = findViewById(R.id.tvVoicePreviewHeader)
        svVoicePreview = findViewById(R.id.svVoicePreview)
        voicePreviewContainer = findViewById(R.id.voicePreviewContainer)
        btnVoiceCommit = findViewById(R.id.btnVoiceCommit)

        findViewById<View>(R.id.voiceRootBackdrop).setOnClickListener { finish() }
        findViewById<MaterialButton>(R.id.btnVoiceClose).setOnClickListener { finish() }
        findViewById<MaterialButton>(R.id.btnVoiceCancel).setOnClickListener { finish() }

        btnOpenMainSettings.setOnClickListener {
            startActivity(Intent(this, MainActivity::class.java))
            finish()
        }

        btnVoiceMic.setOnClickListener {
            if (isListening) stopVoiceCapture() else requestAndStartVoice()
        }

        btnVoiceParse.setOnClickListener {
            stopVoiceCapture()
            parseCurrentText()
        }

        btnVoiceCommit.setOnClickListener {
            commitSelectedActions()
        }

        handleLaunchIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleLaunchIntent(intent)
    }

    override fun onDestroy() {
        stopVoiceCapture()
        speechRecognizer?.destroy()
        speechRecognizer = null
        uiScope.cancel()
        super.onDestroy()
    }

    private fun handleLaunchIntent(intent: Intent?) {
        val token = SleepPrefs.getToken(this)
        if (token.isBlank()) {
            cardMissingToken.visibility = View.VISIBLE
            btnVoiceMic.isEnabled = false
            btnVoiceParse.isEnabled = false
            setStatus("先にDUMP Webの設定タブから連携トークンを設定してください。", R.color.accent_amber)
            return
        }
        cardMissingToken.visibility = View.GONE
        btnVoiceMic.isEnabled = true
        btnVoiceParse.isEnabled = true

        val uri = intent?.data
        val initialText = uri?.getQueryParameter("text")?.trim()
            ?: uri?.getQueryParameter("q")?.trim()
            ?: intent?.getStringExtra("text")?.trim()
            ?: ""
        val autoMicParam = uri?.getQueryParameter("autoMic")

        if (initialText.isNotEmpty()) {
            etVoiceText.setText(initialText)
            etVoiceText.setSelection(initialText.length)
            parseCurrentText()
        } else if (autoMicParam != "0" && autoMicParam != "false") {
            requestAndStartVoice()
        }
    }

    private fun requestAndStartVoice() {
        if (SleepPrefs.getToken(this).isBlank()) return
        val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
        if (granted) {
            startVoiceCapture()
        } else {
            audioPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    private fun startVoiceCapture() {
        if (isBusy) return
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ja-JP")
                putExtra(RecognizerIntent.EXTRA_PROMPT, "DUMPに記録する内容を話してください")
            }
            try {
                fallbackSpeechLauncher.launch(intent)
            } catch (_: Exception) {
                setStatus("音声認識サービスが利用できません。テキストを入力してください。", R.color.accent_amber)
            }
            return
        }

        if (speechRecognizer == null) {
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
                setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        isListening = true
                        updateMicButtonUI()
                        setStatus("🎙️ 聴き取り中… そのまま話してください", R.color.accent_indigo_light)
                    }

                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}

                    override fun onEndOfSpeech() {
                        setStatus("文字起こしを確定中…", R.color.text_muted)
                    }

                    override fun onError(error: Int) {
                        isListening = false
                        updateMicButtonUI()
                        val msg = when (error) {
                            SpeechRecognizer.ERROR_NO_MATCH,
                            SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "音声を認識できませんでした。もう一度押すか文字入力してください。"
                            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "マイク権限が必要です。"
                            SpeechRecognizer.ERROR_NETWORK,
                            SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "音声認識のネットワークエラーです。"
                            else -> "音声認識エラー ($error)"
                        }
                        setStatus(msg, R.color.accent_amber)
                    }

                    override fun onPartialResults(partialResults: Bundle?) {
                        val partial = partialResults
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            ?.firstOrNull()
                            ?.trim()
                            .orEmpty()
                        if (partial.isNotEmpty()) {
                            etVoiceText.setText(partial)
                            etVoiceText.setSelection(partial.length)
                        }
                    }

                    override fun onResults(results: Bundle?) {
                        isListening = false
                        updateMicButtonUI()
                        val text = results
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            ?.firstOrNull()
                            ?.trim()
                            .orEmpty()
                        if (text.isNotEmpty()) {
                            etVoiceText.setText(text)
                            etVoiceText.setSelection(text.length)
                            parseCurrentText()
                        } else {
                            setStatus("認識結果が空でした。もう一度お試しください。", R.color.accent_amber)
                        }
                    }

                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
            }
        }

        val recIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ja-JP")
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        }
        try {
            speechRecognizer?.startListening(recIntent)
            isListening = true
            updateMicButtonUI()
        } catch (_: Exception) {
            isListening = false
            updateMicButtonUI()
            setStatus("音声認識を開始できませんでした。", R.color.accent_rose)
        }
    }

    private fun stopVoiceCapture() {
        if (isListening) {
            try {
                speechRecognizer?.stopListening()
            } catch (_: Exception) {
            }
        }
        isListening = false
        updateMicButtonUI()
    }

    private fun updateMicButtonUI() {
        if (isListening) {
            btnVoiceMic.text = "⏹ 停止"
            btnVoiceMic.backgroundTintList = ColorStateList.valueOf(ContextCompat.getColor(this, R.color.accent_rose))
        } else {
            btnVoiceMic.text = "🎙️ 話す"
            btnVoiceMic.backgroundTintList = ColorStateList.valueOf(ContextCompat.getColor(this, R.color.accent_indigo))
        }
    }

    private fun parseCurrentText() {
        val text = etVoiceText.text.toString().trim()
        if (text.isEmpty()) {
            setStatus("記録したい内容を入力するか話しかけてください。", R.color.accent_amber)
            return
        }
        val token = SleepPrefs.getToken(this)
        val endpoint = SleepPrefs.getEndpointUrl(this)
        if (token.isBlank()) return

        isBusy = true
        btnVoiceParse.isEnabled = false
        btnVoiceCommit.isEnabled = false
        setStatus("✨ 記録内容を解析中…", R.color.accent_indigo_light)

        uiScope.launch {
            try {
                val res = withContext(Dispatchers.IO) {
                    AssistantApiClient.parse(endpoint, token, text)
                }
                if (!res.ok) {
                    setStatus("✕ 解析失敗: ${res.error}", R.color.accent_rose)
                    return@launch
                }
                parsedActions = res.actions
                tvVoiceEngineBadge.text = if (res.engine == "gemini") "✨ Gemini AI" else "⚡ ルール解析"
                tvVoiceEngineBadge.visibility = View.VISIBLE
                renderPreviewCards()
                if (parsedActions.isEmpty()) {
                    setStatus("記録候補が見つかりませんでした。表現を変えてお試しください。", R.color.accent_amber)
                } else {
                    setStatus("✓ ${parsedActions.size}件の候補を抽出しました。確認して保存してください。", R.color.accent_emerald)
                }
            } finally {
                isBusy = false
                btnVoiceParse.isEnabled = true
                updateCommitButtonState()
            }
        }
    }

    private fun typeBadgeLabel(type: String): String = when (type) {
        "supple" -> "💊 サプリ"
        "meal" -> "🍽️ 食事・飲料"
        "inbox" -> "📥 DUMP"
        "checklist" -> "✅ リスト"
        "workout" -> "💪 筋トレ"
        "sleep" -> "🌙 睡眠"
        else -> "📝 メモ"
    }

    private fun renderPreviewCards() {
        voicePreviewContainer.removeAllViews()
        if (parsedActions.isEmpty()) {
            tvVoicePreviewHeader.visibility = View.GONE
            svVoicePreview.visibility = View.GONE
            updateCommitButtonState()
            return
        }
        tvVoicePreviewHeader.visibility = View.VISIBLE
        svVoicePreview.visibility = View.VISIBLE

        for (action in parsedActions) {
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundResource(R.drawable.bg_input)
                setPadding(24, 18, 24, 18)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = 14
                }
            }

            val topRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = android.view.Gravity.CENTER_VERTICAL
            }

            val cb = CheckBox(this).apply {
                isChecked = action.selected
                text = "${typeBadgeLabel(action.type)}  ${action.summary}"
                setTextColor(ContextCompat.getColor(this@DumpVoiceActivity, R.color.text_primary))
                textSize = 13f
                setOnCheckedChangeListener { _, checked ->
                    action.selected = checked
                    updateCommitButtonState()
                }
            }
            topRow.addView(cb)
            card.addView(topRow)

            if (action.detail.isNotBlank()) {
                val detailView = TextView(this).apply {
                    text = action.detail
                    setTextColor(ContextCompat.getColor(this@DumpVoiceActivity, R.color.text_muted))
                    textSize = 11f
                    setPadding(84, 2, 0, 0)
                }
                card.addView(detailView)
            }

            voicePreviewContainer.addView(card)
        }
        updateCommitButtonState()
    }

    private fun updateCommitButtonState() {
        val count = parsedActions.count { it.selected }
        btnVoiceCommit.isEnabled = !isBusy && count > 0
        btnVoiceCommit.text = if (count > 0) "💾 保存する (${count}件)" else "💾 保存する"
    }

    private fun commitSelectedActions() {
        val selected = parsedActions.filter { it.selected }
        if (selected.isEmpty()) return
        val token = SleepPrefs.getToken(this)
        val endpoint = SleepPrefs.getEndpointUrl(this)
        if (token.isBlank()) return

        isBusy = true
        btnVoiceCommit.isEnabled = false
        btnVoiceParse.isEnabled = false
        setStatus("💾 DUMPへ保存中…", R.color.accent_indigo_light)

        uiScope.launch {
            try {
                val res = withContext(Dispatchers.IO) {
                    AssistantApiClient.commit(endpoint, token, selected)
                }
                if (!res.ok) {
                    setStatus("✕ 保存失敗: ${res.error}", R.color.accent_rose)
                    return@launch
                }
                val msg = "✓ ${res.savedCount}件をDUMPに保存しました"
                SleepPrefs.appendLog(this@DumpVoiceActivity, "音声記録: ${res.savedCount}件保存")
                Toast.makeText(this@DumpVoiceActivity, msg, Toast.LENGTH_SHORT).show()
                finish()
            } finally {
                isBusy = false
                btnVoiceParse.isEnabled = true
                updateCommitButtonState()
            }
        }
    }

    private fun setStatus(text: String, colorRes: Int) {
        tvVoiceStatus.text = text
        tvVoiceStatus.setTextColor(ContextCompat.getColor(this, colorRes))
    }
}
