package dev.dumpapp.sleepsensor

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.SwitchCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

class MainActivity : AppCompatActivity() {

    private val uiScope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private val jstZone = ZoneId.of("Asia/Tokyo")
    private val spanFmt = DateTimeFormatter.ofPattern("M/d HH:mm")

    private lateinit var tvPermissionStatus: TextView
    private lateinit var btnGrantPermission: Button
    private lateinit var switchAutoSync: SwitchCompat
    private lateinit var tvLastSync: TextView
    private lateinit var btnSyncNow: Button
    private lateinit var btnPingTest: Button
    private lateinit var previewContainer: LinearLayout
    private lateinit var tvPreviewEmpty: TextView
    private lateinit var etToken: EditText
    private lateinit var etEndpoint: EditText
    private lateinit var etMinSleep: EditText
    private lateinit var etMergeGap: EditText
    private lateinit var btnSaveSettings: Button
    private lateinit var btnClearSentCache: Button
    private lateinit var tvLogs: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        tvPermissionStatus = findViewById(R.id.tvPermissionStatus)
        btnGrantPermission = findViewById(R.id.btnGrantPermission)
        switchAutoSync = findViewById(R.id.switchAutoSync)
        tvLastSync = findViewById(R.id.tvLastSync)
        btnSyncNow = findViewById(R.id.btnSyncNow)
        btnPingTest = findViewById(R.id.btnPingTest)
        previewContainer = findViewById(R.id.previewContainer)
        tvPreviewEmpty = findViewById(R.id.tvPreviewEmpty)
        etToken = findViewById(R.id.etToken)
        etEndpoint = findViewById(R.id.etEndpoint)
        etMinSleep = findViewById(R.id.etMinSleep)
        etMergeGap = findViewById(R.id.etMergeGap)
        btnSaveSettings = findViewById(R.id.btnSaveSettings)
        btnClearSentCache = findViewById(R.id.btnClearSentCache)
        tvLogs = findViewById(R.id.tvLogs)

        loadSettingsIntoViews()
        handleDeepLink(intent)

        btnGrantPermission.setOnClickListener {
            try {
                val i = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                    data = Uri.parse("package:$packageName")
                }
                startActivity(i)
            } catch (_: Exception) {
                startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
            }
        }

        switchAutoSync.setOnCheckedChangeListener { _, isChecked ->
            SleepPrefs.setAutoSyncEnabled(this, isChecked)
            SleepSyncManager.scheduleOrCancelPeriodicWork(this)
            SleepPrefs.appendLog(this, if (isChecked) "自動同期をONにしました" else "自動同期をOFFにしました")
            refreshLogs()
        }

        btnSaveSettings.setOnClickListener {
            saveSettingsFromViews()
        }

        btnClearSentCache.setOnClickListener {
            SleepPrefs.clearSentSessions(this)
            SleepPrefs.appendLog(this, "送信済み履歴キャッシュをリセットしました")
            Toast.makeText(this, "送信済み履歴をリセットしました", Toast.LENGTH_SHORT).show()
            refreshAll()
        }

        btnPingTest.setOnClickListener {
            saveSettingsFromViews(showToast = false)
            val token = SleepPrefs.getToken(this)
            val endpoint = SleepPrefs.getEndpointUrl(this)
            btnPingTest.isEnabled = false
            uiScope.launch {
                val res = withContext(Dispatchers.IO) {
                    SleepApiClient.sendPing(endpoint, token)
                }
                btnPingTest.isEnabled = true
                val msg = if (res.ok) "接続テスト成功（DUMPへ疎通しました）" else "接続テスト失敗: ${res.message}"
                SleepPrefs.appendLog(this@MainActivity, msg)
                Toast.makeText(this@MainActivity, msg, Toast.LENGTH_SHORT).show()
                refreshLogs()
            }
        }

        btnSyncNow.setOnClickListener {
            saveSettingsFromViews(showToast = false)
            btnSyncNow.isEnabled = false
            btnSyncNow.text = "検出・送信中..."
            uiScope.launch {
                val summary = withContext(Dispatchers.IO) {
                    SleepSyncManager.syncNow(this@MainActivity, isBackground = false)
                }
                btnSyncNow.isEnabled = true
                btnSyncNow.text = "今すぐ検出・送信"
                Toast.makeText(this@MainActivity, summary.message, Toast.LENGTH_SHORT).show()
                refreshAll()
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleDeepLink(intent)
        loadSettingsIntoViews()
        refreshAll()
    }

    override fun onResume() {
        super.onResume()
        SleepSyncManager.scheduleOrCancelPeriodicWork(this)
        refreshAll()
    }

    override fun onDestroy() {
        super.onDestroy()
        uiScope.cancel()
    }

    private fun handleDeepLink(intent: Intent?) {
        val uri = intent?.data ?: return
        if (uri.scheme != "dumpsleep" || uri.host != "setup") return

        val token = uri.getQueryParameter("token")?.trim().orEmpty()
        val endpoint = uri.getQueryParameter("endpoint")?.trim().orEmpty()
        var changed = false
        if (token.isNotEmpty()) {
            SleepPrefs.setToken(this, token)
            changed = true
        }
        if (endpoint.isNotEmpty()) {
            SleepPrefs.setEndpointUrl(this, endpoint)
            changed = true
        }
        if (changed) {
            SleepSyncManager.scheduleOrCancelPeriodicWork(this)
            SleepPrefs.appendLog(this, "Web連携リンクからトークンを設定しました")
            loadSettingsIntoViews()
            Toast.makeText(this, "DUMP連携設定を取り込みました", Toast.LENGTH_SHORT).show()
        }
    }

    private fun loadSettingsIntoViews() {
        etToken.setText(SleepPrefs.getToken(this))
        etEndpoint.setText(SleepPrefs.getEndpointUrl(this))
        etMinSleep.setText(SleepPrefs.getMinSleepMinutes(this).toString())
        etMergeGap.setText(SleepPrefs.getMergeGapMinutes(this).toString())
        switchAutoSync.isChecked = SleepPrefs.isAutoSyncEnabled(this)
    }

    private fun saveSettingsFromViews(showToast: Boolean = true) {
        val token = etToken.text.toString().trim()
        val endpoint = etEndpoint.text.toString().trim().ifEmpty { SleepPrefs.DEFAULT_ENDPOINT }
        val minSleep = etMinSleep.text.toString().toIntOrNull() ?: 120
        val mergeGap = etMergeGap.text.toString().toIntOrNull() ?: 30

        SleepPrefs.setToken(this, token)
        SleepPrefs.setEndpointUrl(this, endpoint)
        SleepPrefs.setMinSleepMinutes(this, minSleep)
        SleepPrefs.setMergeGapMinutes(this, mergeGap)
        SleepSyncManager.scheduleOrCancelPeriodicWork(this)

        if (showToast) {
            SleepPrefs.appendLog(this, "設定を保存しました")
            Toast.makeText(this, "設定を保存しました", Toast.LENGTH_SHORT).show()
            refreshAll()
        }
    }

    private fun refreshAll() {
        refreshPermissionCard()
        refreshSyncSummary()
        refreshPreviewList()
        refreshLogs()
    }

    private fun refreshPermissionCard() {
        val granted = SleepUsageDetector.hasUsageStatsPermission(this)
        if (granted) {
            tvPermissionStatus.text = "✓ 使用状況へのアクセスが許可されています"
            tvPermissionStatus.setTextColor(ContextCompat.getColor(this, R.color.accent_emerald))
            btnGrantPermission.visibility = View.GONE
        } else {
            tvPermissionStatus.text = "未許可です。下のボタンから「DUMP 睡眠センサー」を探して許可をONにしてください。"
            tvPermissionStatus.setTextColor(ContextCompat.getColor(this, R.color.accent_amber))
            btnGrantPermission.visibility = View.VISIBLE
        }
    }

    private fun refreshSyncSummary() {
        val at = SleepPrefs.getLastSyncAt(this)
        val msg = SleepPrefs.getLastSyncMessage(this)
        if (at > 0L) {
            val timeStr = Instant.ofEpochMilli(at).atZone(jstZone).format(spanFmt)
            tvLastSync.text = "最終同期 ($timeStr): $msg"
        } else {
            tvLastSync.text = "最終同期: まだありません"
        }
    }

    private fun refreshPreviewList() {
        previewContainer.removeAllViews()
        if (!SleepUsageDetector.hasUsageStatsPermission(this)) {
            tvPreviewEmpty.text = "権限を許可すると、直近72時間の睡眠候補が表示されます"
            tvPreviewEmpty.visibility = View.VISIBLE
            return
        }
        val sessions = SleepUsageDetector.detectSleepSessions(
            context = this,
            lookbackHours = 72,
            minSleepMinutes = SleepPrefs.getMinSleepMinutes(this),
            mergeGapMinutes = SleepPrefs.getMergeGapMinutes(this),
            minEndedAgoMinutes = 1
        )
        if (sessions.isEmpty()) {
            tvPreviewEmpty.text = "条件に合う睡眠候補はまだありません（最小 ${SleepPrefs.getMinSleepMinutes(this)}分以上）"
            tvPreviewEmpty.visibility = View.VISIBLE
            return
        }
        tvPreviewEmpty.visibility = View.GONE
        for (s in sessions.take(10)) {
            val startStr = Instant.ofEpochMilli(s.startMs).atZone(jstZone).format(spanFmt)
            val endStr = Instant.ofEpochMilli(s.endMs).atZone(jstZone).format(spanFmt)
            val durH = s.durationMinutes / 60
            val durM = s.durationMinutes % 60
            val sent = SleepPrefs.isSessionSent(this, s.startMs, s.endMs)
            val awakeNote = if (s.awakeMinutes > 0) " / 覚醒${s.awakeMinutes}m" else ""
            val statusTag = if (sent) " [送信済]" else " [未送信]"

            val row = TextView(this).apply {
                text = "$startStr → $endStr  (${durH}h${durM.toString().padStart(2, '0')}m$awakeNote)$statusTag"
                textSize = 12f
                setPadding(0, 6, 0, 6)
                setTextColor(
                    ContextCompat.getColor(
                        this@MainActivity,
                        if (sent) R.color.accent_emerald else R.color.text_primary
                    )
                )
            }
            previewContainer.addView(row)
        }
    }

    private fun refreshLogs() {
        val logs = SleepPrefs.getLogs(this)
        tvLogs.text = if (logs.isEmpty()) "ログはまだありません" else logs.joinToString("\n")
    }
}
