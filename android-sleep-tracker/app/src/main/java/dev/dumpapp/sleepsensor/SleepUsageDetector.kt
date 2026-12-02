package dev.dumpapp.sleepsensor

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Process
import kotlin.math.roundToInt

data class DetectedSleepSession(
    val startMs: Long,
    val endMs: Long,
    val durationMinutes: Int,
    val awakeMinutes: Int
)

object SleepUsageDetector {
    private const val EVENT_MOVE_TO_FOREGROUND = 1
    private const val EVENT_SCREEN_INTERACTIVE = 15
    private const val EVENT_SCREEN_NON_INTERACTIVE = 16
    private const val EVENT_KEYGUARD_HIDDEN = 18

    private const val BRIEF_WAKE_MAX_MS = 60_000L
    private const val MAX_SPAN_MINUTES = 1080

    private data class RawInterval(
        val startMs: Long,
        var endMs: Long,
        var wokeWithUnlock: Boolean,
        var awakeMinutes: Int = 0
    )

    fun hasUsageStatsPermission(context: Context): Boolean {
        val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            appOps.unsafeCheckOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                Process.myUid(),
                context.packageName
            )
        } else {
            @Suppress("DEPRECATION")
            appOps.checkOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                Process.myUid(),
                context.packageName
            )
        }
        return if (mode == AppOpsManager.MODE_DEFAULT) {
            context.checkCallingOrSelfPermission("android.permission.PACKAGE_USAGE_STATS") ==
                PackageManager.PERMISSION_GRANTED
        } else {
            mode == AppOpsManager.MODE_ALLOWED
        }
    }

    fun detectSleepSessions(
        context: Context,
        lookbackHours: Int = 72,
        minSleepMinutes: Int = 120,
        mergeGapMinutes: Int = 30,
        minEndedAgoMinutes: Int = 15
    ): List<DetectedSleepSession> {
        if (!hasUsageStatsPermission(context)) return emptyList()

        val usageStatsManager =
            context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return emptyList()

        val now = System.currentTimeMillis()
        val beginTime = now - lookbackHours.toLong() * 3600_000L
        val events = usageStatsManager.queryEvents(beginTime, now) ?: return emptyList()

        val rawList = mutableListOf<RawInterval>()
        var currentOffStart: Long? = null
        val event = UsageEvents.Event()

        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            val ts = event.timeStamp
            when (event.eventType) {
                EVENT_SCREEN_NON_INTERACTIVE -> {
                    if (currentOffStart == null) {
                        currentOffStart = ts
                    }
                }

                EVENT_SCREEN_INTERACTIVE -> {
                    val start = currentOffStart
                    if (start != null && ts > start) {
                        rawList.add(RawInterval(start, ts, wokeWithUnlock = false))
                    }
                    currentOffStart = null
                }

                EVENT_KEYGUARD_HIDDEN, EVENT_MOVE_TO_FOREGROUND -> {
                    val start = currentOffStart
                    if (start != null && ts > start) {
                        rawList.add(RawInterval(start, ts, wokeWithUnlock = true))
                        currentOffStart = null
                    } else if (rawList.isNotEmpty()) {
                        val last = rawList.last()
                        if (ts - last.endMs in 0..BRIEF_WAKE_MAX_MS) {
                            last.wokeWithUnlock = true
                        }
                    }
                }
            }
        }

        if (rawList.isEmpty()) return emptyList()

        // 1. 通知などで一瞬画面が点いただけ（60秒未満かつロック解除・操作なし）の区間をシームレス結合
        val seamless = mutableListOf<RawInterval>()
        for (interval in rawList) {
            val prev = seamless.lastOrNull()
            if (prev != null &&
                !prev.wokeWithUnlock &&
                (interval.startMs - prev.endMs) in 0 until BRIEF_WAKE_MAX_MS
            ) {
                prev.endMs = interval.endMs
                prev.wokeWithUnlock = interval.wokeWithUnlock
            } else {
                seamless.add(interval.copy())
            }
        }

        // 2. 直近すぎてまだ二度寝・起床確定前の区間は除外
        val endCutoff = now - minEndedAgoMinutes.toLong() * 60_000L
        val candidateMinMs = minOf(30, minSleepMinutes / 2).coerceAtLeast(10) * 60_000L
        val candidates = seamless.filter { it.endMs <= endCutoff && (it.endMs - it.startMs) >= candidateMinMs }
        if (candidates.isEmpty()) return emptyList()

        // 3. 深夜の一時的なスマホ確認（mergeGapMinutes以内）を1つの睡眠に結合
        val merged = mutableListOf<RawInterval>()
        val mergeGapMaxMs = mergeGapMinutes.toLong() * 60_000L
        val maxSpanMs = MAX_SPAN_MINUTES.toLong() * 60_000L

        for (seg in candidates) {
            val prev = merged.lastOrNull()
            if (prev != null) {
                val gapMs = seg.startMs - prev.endMs
                val combinedSpanMs = seg.endMs - prev.startMs
                if (gapMs in 0..mergeGapMaxMs && combinedSpanMs in 1..maxSpanMs) {
                    val gapMin = (gapMs / 60_000.0).roundToInt().coerceAtLeast(0)
                    prev.endMs = seg.endMs
                    prev.awakeMinutes += gapMin
                    prev.wokeWithUnlock = seg.wokeWithUnlock
                    continue
                }
            }
            merged.add(seg.copy())
        }

        // 4. 最小睡眠時間以上でフィルタリング
        return merged.mapNotNull { seg ->
            val totalMin = ((seg.endMs - seg.startMs) / 60_000.0).roundToInt()
            val durationMin = totalMin - seg.awakeMinutes
            if (durationMin >= minSleepMinutes && totalMin in 1..MAX_SPAN_MINUTES) {
                DetectedSleepSession(
                    startMs = seg.startMs,
                    endMs = seg.endMs,
                    durationMinutes = durationMin,
                    awakeMinutes = seg.awakeMinutes
                )
            } else {
                null
            }
        }.sortedByDescending { it.endMs }
    }
}
