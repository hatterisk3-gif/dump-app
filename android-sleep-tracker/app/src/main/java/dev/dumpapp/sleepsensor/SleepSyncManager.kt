package dev.dumpapp.sleepsensor

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

data class SyncSummary(
    val ok: Boolean,
    val sentCount: Int,
    val detectedCount: Int,
    val message: String,
    val retryable: Boolean = false
)

object SleepSyncManager {
    private const val UNIQUE_WORK_NAME = "dump_sleep_periodic_sync"

    fun scheduleOrCancelPeriodicWork(context: Context) {
        val wm = WorkManager.getInstance(context)
        val enabled = SleepPrefs.isAutoSyncEnabled(context)
        val hasToken = SleepPrefs.getToken(context).isNotBlank()
        if (enabled && hasToken) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = PeriodicWorkRequestBuilder<SleepSyncWorker>(2, TimeUnit.HOURS)
                .setConstraints(constraints)
                .build()
            wm.enqueueUniquePeriodicWork(
                UNIQUE_WORK_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                req
            )
        } else {
            wm.cancelUniqueWork(UNIQUE_WORK_NAME)
        }
    }

    fun syncNow(context: Context, isBackground: Boolean): SyncSummary {
        val now = System.currentTimeMillis()
        if (!SleepUsageDetector.hasUsageStatsPermission(context)) {
            val msg = "使用状況へのアクセス権限がありません"
            SleepPrefs.setLastSyncResult(context, now, msg)
            if (!isBackground) SleepPrefs.appendLog(context, msg)
            return SyncSummary(ok = false, sentCount = 0, detectedCount = 0, message = msg)
        }

        val token = SleepPrefs.getToken(context)
        if (token.isBlank()) {
            val msg = "Webhookトークンが未設定です"
            SleepPrefs.setLastSyncResult(context, now, msg)
            if (!isBackground) SleepPrefs.appendLog(context, msg)
            return SyncSummary(ok = false, sentCount = 0, detectedCount = 0, message = msg)
        }

        val endpoint = SleepPrefs.getEndpointUrl(context)
        val configRes = SleepApiClient.fetchConfig(endpoint, token)
        val remoteCfg = configRes.remoteConfig
        if (configRes.ok && remoteCfg != null) {
            if (SleepPrefs.applyRemoteConfig(context, remoteCfg)) {
                SleepPrefs.appendLog(
                    context,
                    "Web設定を反映: 最小${remoteCfg.minAutoMinutes}分 / 結合${remoteCfg.mergeGapMinutes}分 / 開始待機${remoteCfg.startDelayMinutes}分"
                )
            }
        }

        val minSleep = SleepPrefs.getMinSleepMinutes(context)
        val mergeGap = SleepPrefs.getMergeGapMinutes(context)
        val startDelay = SleepPrefs.getStartDelayMinutes(context)
        val minEndedAgo = if (isBackground) 15 else 1

        val sessions = SleepUsageDetector.detectSleepSessions(
            context = context,
            lookbackHours = 72,
            minSleepMinutes = minSleep,
            mergeGapMinutes = mergeGap,
            startDelayMinutes = startDelay,
            minEndedAgoMinutes = minEndedAgo
        )

        val unsent = sessions
            .filter { !SleepPrefs.isSessionSent(context, it.startMs, it.endMs) }
            .sortedBy { it.endMs }

        if (unsent.isEmpty()) {
            val msg = "新規の未送信睡眠はありません（検出 ${sessions.size}件）"
            SleepPrefs.setLastSyncResult(context, now, msg)
            if (!isBackground) SleepPrefs.appendLog(context, msg)
            return SyncSummary(ok = true, sentCount = 0, detectedCount = sessions.size, message = msg)
        }

        var sentCount = 0
        for (session in unsent) {
            val res = SleepApiClient.sendSleepRecord(endpoint, token, session)
            if (res.ok) {
                SleepPrefs.markSessionSent(context, session.startMs, session.endMs)
                sentCount++
            } else {
                val msg = "送信エラー (${sentCount}/${unsent.size}件完了): ${res.message}"
                SleepPrefs.setLastSyncResult(context, now, msg)
                SleepPrefs.appendLog(context, msg)
                return SyncSummary(
                    ok = false,
                    sentCount = sentCount,
                    detectedCount = sessions.size,
                    message = msg,
                    retryable = res.retryable
                )
            }
        }

        val msg = "睡眠 ${sentCount}件をDUMPへ送信しました"
        SleepPrefs.setLastSyncResult(context, now, msg)
        SleepPrefs.appendLog(context, msg)
        return SyncSummary(ok = true, sentCount = sentCount, detectedCount = sessions.size, message = msg)
    }
}
