package dev.dumpapp.sleepsensor

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

data class SentSession(
    val startMs: Long,
    val endMs: Long,
    val sentAt: Long
)

object SleepPrefs {
    private const val PREFS_NAME = "dump_sleep_sensor_prefs"
    private const val KEY_TOKEN = "webhook_token"
    private const val KEY_ENDPOINT = "endpoint_url"
    private const val KEY_AUTO_SYNC = "auto_sync_enabled"
    private const val KEY_MIN_SLEEP = "min_sleep_minutes"
    private const val KEY_MERGE_GAP = "merge_gap_minutes"
    private const val KEY_START_DELAY = "start_delay_minutes"
    private const val KEY_LAST_SYNC_AT = "last_sync_at"
    private const val KEY_LAST_SYNC_MSG = "last_sync_message"
    private const val KEY_SENT_SESSIONS = "sent_sessions_json"
    private const val KEY_LOGS = "logs_json"

    const val DEFAULT_ENDPOINT = "https://dump-media.hatterisk3.workers.dev/sleep"
    private const val RETENTION_MS = 60L * 24L * 60L * 60L * 1000L
    private const val MAX_LOGS = 15

    private val jstZone = ZoneId.of("Asia/Tokyo")
    private val logTimeFmt = DateTimeFormatter.ofPattern("MM/dd HH:mm:ss")

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getToken(context: Context): String =
        prefs(context).getString(KEY_TOKEN, "")?.trim().orEmpty()

    fun setToken(context: Context, token: String) {
        prefs(context).edit().putString(KEY_TOKEN, token.trim()).apply()
    }

    fun getEndpointUrl(context: Context): String {
        val v = prefs(context).getString(KEY_ENDPOINT, DEFAULT_ENDPOINT)?.trim().orEmpty()
        return if (v.isEmpty()) DEFAULT_ENDPOINT else v
    }

    fun setEndpointUrl(context: Context, url: String) {
        val clean = url.trim().ifEmpty { DEFAULT_ENDPOINT }
        prefs(context).edit().putString(KEY_ENDPOINT, clean).apply()
    }

    fun isAutoSyncEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_AUTO_SYNC, true)

    fun setAutoSyncEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_AUTO_SYNC, enabled).apply()
    }

    fun getMinSleepMinutes(context: Context): Int =
        prefs(context).getInt(KEY_MIN_SLEEP, 120).coerceIn(30, 480)

    fun setMinSleepMinutes(context: Context, minutes: Int) {
        prefs(context).edit().putInt(KEY_MIN_SLEEP, minutes.coerceIn(30, 480)).apply()
    }

    fun getMergeGapMinutes(context: Context): Int =
        prefs(context).getInt(KEY_MERGE_GAP, 30).coerceIn(0, 120)

    fun setMergeGapMinutes(context: Context, minutes: Int) {
        prefs(context).edit().putInt(KEY_MERGE_GAP, minutes.coerceIn(0, 120)).apply()
    }

    fun getStartDelayMinutes(context: Context): Int =
        prefs(context).getInt(KEY_START_DELAY, 0).coerceIn(0, 60)

    fun setStartDelayMinutes(context: Context, minutes: Int) {
        prefs(context).edit().putInt(KEY_START_DELAY, minutes.coerceIn(0, 60)).apply()
    }

    fun applyRemoteConfig(context: Context, config: RemoteSleepConfig): Boolean {
        val newMin = config.minAutoMinutes.coerceIn(30, 480)
        val newGap = config.mergeGapMinutes.coerceIn(0, 120)
        val newDelay = config.startDelayMinutes.coerceIn(0, 60)
        val changed = getMinSleepMinutes(context) != newMin ||
            getMergeGapMinutes(context) != newGap ||
            getStartDelayMinutes(context) != newDelay
        if (changed) {
            prefs(context).edit()
                .putInt(KEY_MIN_SLEEP, newMin)
                .putInt(KEY_MERGE_GAP, newGap)
                .putInt(KEY_START_DELAY, newDelay)
                .apply()
        }
        return changed
    }

    fun getLastSyncAt(context: Context): Long =
        prefs(context).getLong(KEY_LAST_SYNC_AT, 0L)

    fun getLastSyncMessage(context: Context): String =
        prefs(context).getString(KEY_LAST_SYNC_MSG, "") ?: ""

    fun setLastSyncResult(context: Context, timestampMs: Long, message: String) {
        prefs(context).edit()
            .putLong(KEY_LAST_SYNC_AT, timestampMs)
            .putString(KEY_LAST_SYNC_MSG, message)
            .apply()
    }

    fun getSentSessions(context: Context): List<SentSession> {
        val raw = prefs(context).getString(KEY_SENT_SESSIONS, "[]") ?: "[]"
        val cutoff = System.currentTimeMillis() - RETENTION_MS
        val result = mutableListOf<SentSession>()
        try {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val startMs = obj.optLong("startMs", 0L)
                val endMs = obj.optLong("endMs", 0L)
                val sentAt = obj.optLong("sentAt", 0L)
                if (startMs > 0L && endMs > startMs && sentAt >= cutoff) {
                    result.add(SentSession(startMs, endMs, sentAt))
                }
            }
        } catch (_: Exception) {
        }
        return result
    }

    fun isSessionSent(context: Context, startMs: Long, endMs: Long): Boolean {
        val sessions = getSentSessions(context)
        val candLen = (endMs - startMs).coerceAtLeast(1L)
        return sessions.any { s ->
            val nearExact = kotlin.math.abs(s.startMs - startMs) <= 120_000L &&
                kotlin.math.abs(s.endMs - endMs) <= 120_000L
            if (nearExact) return@any true

            val overlapStart = maxOf(s.startMs, startMs)
            val overlapEnd = minOf(s.endMs, endMs)
            if (overlapEnd <= overlapStart) return@any false

            val overlapMs = (overlapEnd - overlapStart).toDouble()
            val sentLen = (s.endMs - s.startMs).coerceAtLeast(1L)
            (overlapMs / candLen) >= 0.8 || (overlapMs / sentLen) >= 0.8
        }
    }

    fun markSessionSent(context: Context, startMs: Long, endMs: Long) {
        val now = System.currentTimeMillis()
        val list = getSentSessions(context).toMutableList()
        list.add(SentSession(startMs, endMs, now))
        val arr = JSONArray()
        for (item in list.takeLast(300)) {
            arr.put(
                JSONObject()
                    .put("startMs", item.startMs)
                    .put("endMs", item.endMs)
                    .put("sentAt", item.sentAt)
            )
        }
        prefs(context).edit().putString(KEY_SENT_SESSIONS, arr.toString()).apply()
    }

    fun clearSentSessions(context: Context) {
        prefs(context).edit().remove(KEY_SENT_SESSIONS).apply()
    }

    fun appendLog(context: Context, message: String) {
        val ts = Instant.now().atZone(jstZone).format(logTimeFmt)
        val line = "[$ts] $message"
        val logs = getLogs(context).toMutableList()
        logs.add(0, line)
        val trimmed = logs.take(MAX_LOGS)
        val arr = JSONArray()
        trimmed.forEach { arr.put(it) }
        prefs(context).edit().putString(KEY_LOGS, arr.toString()).apply()
    }

    fun getLogs(context: Context): List<String> {
        val raw = prefs(context).getString(KEY_LOGS, "[]") ?: "[]"
        val out = mutableListOf<String>()
        try {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                val s = arr.optString(i, "")
                if (s.isNotEmpty()) out.add(s)
            }
        } catch (_: Exception) {
        }
        return out
    }
}
