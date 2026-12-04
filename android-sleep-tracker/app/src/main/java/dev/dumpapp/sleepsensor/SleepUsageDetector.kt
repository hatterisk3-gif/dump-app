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

data class ScreenOffCandidate(
    val startMs: Long,
    val endMs: Long,
    val durationMinutes: Int,
    val awakeMinutes: Int,
    val passedMinSleep: Boolean,
    val passedEndCutoff: Boolean
)

data class SleepDetectionDiagnostics(
    val screenOffEvents: Int,
    val screenOnEvents: Int,
    val unlockEvents: Int,
    val foregroundEvents: Int,
    val hasUnlockEvents: Boolean,
    val candidates: List<ScreenOffCandidate>,
    val sessions: List<DetectedSleepSession>
)

object SleepUsageDetector {
    private const val EVENT_MOVE_TO_FOREGROUND = 1
    private const val EVENT_SCREEN_INTERACTIVE = 15
    private const val EVENT_SCREEN_NON_INTERACTIVE = 16
    private const val EVENT_KEYGUARD_HIDDEN = 18

    private const val NOTIFICATION_WAKE_MAX_MS = 5 * 60_000L
    private const val MIN_SEGMENT_BEFORE_MERGE_MS = 5 * 60_000L
    private const val MIN_ANCHOR_SEGMENT_MS = 10 * 60_000L
    private const val MAX_SPAN_MINUTES = 1080

    private data class RawInterval(
        val startMs: Long,
        var endMs: Long,
        var wokeWithUnlock: Boolean = false,
        var wokeWithUserApp: Boolean = false,
        var awakeMinutes: Int = 0
    )

    private fun isSystemNoisePackage(pkg: String?): Boolean {
        if (pkg.isNullOrBlank()) return true
        val lower = pkg.lowercase()
        return lower == "android" ||
            lower == "com.android.systemui" ||
            lower.contains("systemui") ||
            lower.contains("keyguard") ||
            lower.contains("aod") ||
            lower.contains("alwayson") ||
            lower.contains("ambient") ||
            lower.contains("dreams") ||
            lower.contains("screensaver")
    }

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
        startDelayMinutes: Int = 0,
        minEndedAgoMinutes: Int = 15
    ): List<DetectedSleepSession> {
        return detectWithDiagnostics(
            context = context,
            lookbackHours = lookbackHours,
            minSleepMinutes = minSleepMinutes,
            mergeGapMinutes = mergeGapMinutes,
            startDelayMinutes = startDelayMinutes,
            minEndedAgoMinutes = minEndedAgoMinutes
        ).sessions
    }

    fun detectWithDiagnostics(
        context: Context,
        lookbackHours: Int = 72,
        minSleepMinutes: Int = 120,
        mergeGapMinutes: Int = 30,
        startDelayMinutes: Int = 0,
        minEndedAgoMinutes: Int = 15
    ): SleepDetectionDiagnostics {
        val emptyDiag = SleepDetectionDiagnostics(
            screenOffEvents = 0,
            screenOnEvents = 0,
            unlockEvents = 0,
            foregroundEvents = 0,
            hasUnlockEvents = false,
            candidates = emptyList(),
            sessions = emptyList()
        )
        if (!hasUsageStatsPermission(context)) return emptyDiag

        val usageStatsManager =
            context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return emptyDiag

        val now = System.currentTimeMillis()
        val beginTime = now - lookbackHours.toLong() * 3600_000L
        val events = usageStatsManager.queryEvents(beginTime, now) ?: return emptyDiag

        val rawList = mutableListOf<RawInterval>()
        var currentOffStart: Long? = null
        var screenOffEvents = 0
        var screenOnEvents = 0
        var unlockEvents = 0
        var foregroundEvents = 0
        val event = UsageEvents.Event()

        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            val ts = event.timeStamp
            when (event.eventType) {
                EVENT_SCREEN_NON_INTERACTIVE -> {
                    screenOffEvents++
                    if (currentOffStart == null) {
                        currentOffStart = ts
                    }
                }

                EVENT_SCREEN_INTERACTIVE -> {
                    screenOnEvents++
                    val start = currentOffStart
                    if (start != null && ts > start) {
                        rawList.add(RawInterval(start, ts))
                    }
                    currentOffStart = null
                }

                EVENT_KEYGUARD_HIDDEN -> {
                    unlockEvents++
                    val start = currentOffStart
                    if (start != null && ts > start) {
                        rawList.add(RawInterval(start, ts, wokeWithUnlock = true))
                        currentOffStart = null
                    } else if (rawList.isNotEmpty()) {
                        rawList.last().wokeWithUnlock = true
                    }
                }

                EVENT_MOVE_TO_FOREGROUND -> {
                    foregroundEvents++
                    if (currentOffStart == null && rawList.isNotEmpty() && !isSystemNoisePackage(event.packageName)) {
                        rawList.last().wokeWithUserApp = true
                    }
                }
            }
        }

        val hasUnlockEvents = unlockEvents > 0
        if (rawList.isEmpty()) {
            return SleepDetectionDiagnostics(
                screenOffEvents = screenOffEvents,
                screenOnEvents = screenOnEvents,
                unlockEvents = unlockEvents,
                foregroundEvents = foregroundEvents,
                hasUnlockEvents = hasUnlockEvents,
                candidates = emptyList(),
                sessions = emptyList()
            )
        }

        fun didUserWake(iv: RawInterval): Boolean =
            if (hasUnlockEvents) iv.wokeWithUnlock else iv.wokeWithUserApp

        // 1. 通知や持ち上げ点灯など（ロック解除なしで5分以内の一時点灯）の区間をシームレス結合
        val seamless = mutableListOf<RawInterval>()
        for (interval in rawList) {
            val prev = seamless.lastOrNull()
            if (prev != null &&
                !didUserWake(prev) &&
                (interval.startMs - prev.endMs) in 0..NOTIFICATION_WAKE_MAX_MS
            ) {
                prev.endMs = interval.endMs
                prev.wokeWithUnlock = interval.wokeWithUnlock
                prev.wokeWithUserApp = interval.wokeWithUserApp
            } else {
                seamless.add(interval.copy())
            }
        }

        // 2. 極小区間（5分未満）のみ結合前に除外
        val nonTiny = seamless.filter { (it.endMs - it.startMs) >= MIN_SEGMENT_BEFORE_MERGE_MS }
        if (nonTiny.isEmpty()) {
            return SleepDetectionDiagnostics(
                screenOffEvents = screenOffEvents,
                screenOnEvents = screenOnEvents,
                unlockEvents = unlockEvents,
                foregroundEvents = foregroundEvents,
                hasUnlockEvents = hasUnlockEvents,
                candidates = emptyList(),
                sessions = emptyList()
            )
        }

        // 3. 深夜の一時的なスマホ確認（mergeGapMinutes以内）を1つの睡眠に結合
        val merged = mutableListOf<RawInterval>()
        val mergeGapMaxMs = mergeGapMinutes.toLong() * 60_000L
        val maxSpanMs = MAX_SPAN_MINUTES.toLong() * 60_000L
        val maxMergedAwakeMin = maxOf(mergeGapMinutes * 2, 60)

        for (seg in nonTiny) {
            val prev = merged.lastOrNull()
            if (prev != null) {
                val gapMs = seg.startMs - prev.endMs
                val combinedSpanMs = seg.endMs - prev.startMs
                val gapMin = (gapMs / 60_000.0).roundToInt().coerceAtLeast(0)
                val hasAnchor = (prev.endMs - prev.startMs) >= MIN_ANCHOR_SEGMENT_MS ||
                    (seg.endMs - seg.startMs) >= MIN_ANCHOR_SEGMENT_MS
                if (gapMs in 0..mergeGapMaxMs &&
                    combinedSpanMs in 1..maxSpanMs &&
                    hasAnchor &&
                    prev.awakeMinutes + gapMin <= maxMergedAwakeMin
                ) {
                    prev.endMs = seg.endMs
                    prev.awakeMinutes += gapMin
                    prev.wokeWithUnlock = seg.wokeWithUnlock
                    prev.wokeWithUserApp = seg.wokeWithUserApp
                    continue
                }
            }
            merged.add(seg.copy())
        }

        // 4. 置いてからの待機時間を差し引き、候補を構築して最小睡眠・終了経過でフィルタ
        val delayMs = startDelayMinutes.coerceIn(0, 60).toLong() * 60_000L
        val endCutoff = now - minEndedAgoMinutes.toLong() * 60_000L
        val candidates = merged.mapNotNull { seg ->
            val adjStart = seg.startMs + delayMs
            if (adjStart >= seg.endMs) return@mapNotNull null
            val totalMin = ((seg.endMs - adjStart) / 60_000.0).roundToInt()
            val durationMin = totalMin - seg.awakeMinutes
            if (totalMin in 1..MAX_SPAN_MINUTES && durationMin > 0) {
                ScreenOffCandidate(
                    startMs = adjStart,
                    endMs = seg.endMs,
                    durationMinutes = durationMin,
                    awakeMinutes = seg.awakeMinutes,
                    passedMinSleep = durationMin >= minSleepMinutes,
                    passedEndCutoff = seg.endMs <= endCutoff
                )
            } else {
                null
            }
        }.sortedByDescending { it.durationMinutes }

        val sessions = candidates
            .filter { it.passedMinSleep && it.passedEndCutoff }
            .map {
                DetectedSleepSession(
                    startMs = it.startMs,
                    endMs = it.endMs,
                    durationMinutes = it.durationMinutes,
                    awakeMinutes = it.awakeMinutes
                )
            }
            .sortedByDescending { it.endMs }

        return SleepDetectionDiagnostics(
            screenOffEvents = screenOffEvents,
            screenOnEvents = screenOnEvents,
            unlockEvents = unlockEvents,
            foregroundEvents = foregroundEvents,
            hasUnlockEvents = hasUnlockEvents,
            candidates = candidates,
            sessions = sessions
        )
    }
}
