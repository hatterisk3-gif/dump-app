package dev.dumpapp.mobile;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Process;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

public final class SleepUsageDetector {
    private static final int EVENT_MOVE_TO_FOREGROUND = 1;
    private static final int EVENT_SCREEN_INTERACTIVE = 15;
    private static final int EVENT_SCREEN_NON_INTERACTIVE = 16;
    private static final int EVENT_KEYGUARD_HIDDEN = 18;

    private static final long NOTIFICATION_WAKE_MAX_MS = 5L * 60_000L;
    private static final long MIN_SEGMENT_BEFORE_MERGE_MS = 5L * 60_000L;
    private static final long MIN_ANCHOR_SEGMENT_MS = 10L * 60_000L;
    private static final int MAX_SPAN_MINUTES = 1080;

    private SleepUsageDetector() {}

    public static final class DetectedSleepSession {
        public final long startMs;
        public final long endMs;
        public final int durationMinutes;
        public final int awakeMinutes;

        public DetectedSleepSession(long startMs, long endMs, int durationMinutes, int awakeMinutes) {
            this.startMs = startMs;
            this.endMs = endMs;
            this.durationMinutes = durationMinutes;
            this.awakeMinutes = awakeMinutes;
        }
    }

    public static final class ScreenOffCandidate {
        public final long startMs;
        public final long endMs;
        public final int durationMinutes;
        public final int awakeMinutes;
        public final boolean passedMinSleep;
        public final boolean passedEndCutoff;

        public ScreenOffCandidate(long startMs, long endMs, int durationMinutes, int awakeMinutes,
                                  boolean passedMinSleep, boolean passedEndCutoff) {
            this.startMs = startMs;
            this.endMs = endMs;
            this.durationMinutes = durationMinutes;
            this.awakeMinutes = awakeMinutes;
            this.passedMinSleep = passedMinSleep;
            this.passedEndCutoff = passedEndCutoff;
        }
    }

    public static final class SleepDetectionDiagnostics {
        public final int screenOffEvents;
        public final int screenOnEvents;
        public final int unlockEvents;
        public final int foregroundEvents;
        public final boolean hasUnlockEvents;
        public final List<ScreenOffCandidate> candidates;
        public final List<DetectedSleepSession> sessions;

        public SleepDetectionDiagnostics(int screenOffEvents, int screenOnEvents, int unlockEvents,
                                         int foregroundEvents, boolean hasUnlockEvents,
                                         List<ScreenOffCandidate> candidates,
                                         List<DetectedSleepSession> sessions) {
            this.screenOffEvents = screenOffEvents;
            this.screenOnEvents = screenOnEvents;
            this.unlockEvents = unlockEvents;
            this.foregroundEvents = foregroundEvents;
            this.hasUnlockEvents = hasUnlockEvents;
            this.candidates = candidates;
            this.sessions = sessions;
        }
    }

    private static final class RawInterval {
        final long startMs;
        long endMs;
        boolean wokeWithUnlock;
        boolean wokeWithUserApp;
        int awakeMinutes;

        RawInterval(long startMs, long endMs, boolean wokeWithUnlock, boolean wokeWithUserApp, int awakeMinutes) {
            this.startMs = startMs;
            this.endMs = endMs;
            this.wokeWithUnlock = wokeWithUnlock;
            this.wokeWithUserApp = wokeWithUserApp;
            this.awakeMinutes = awakeMinutes;
        }

        RawInterval copy() {
            return new RawInterval(startMs, endMs, wokeWithUnlock, wokeWithUserApp, awakeMinutes);
        }
    }

    private static boolean isSystemNoisePackage(String pkg) {
        if (pkg == null || pkg.trim().isEmpty()) return true;
        String lower = pkg.toLowerCase(Locale.ROOT);
        return "android".equals(lower)
                || "com.android.systemui".equals(lower)
                || lower.contains("systemui")
                || lower.contains("keyguard")
                || lower.contains("aod")
                || lower.contains("alwayson")
                || lower.contains("ambient")
                || lower.contains("dreams")
                || lower.contains("screensaver");
    }

    @SuppressWarnings("deprecation")
    public static boolean hasUsageStatsPermission(Context context) {
        AppOpsManager appOps = (AppOpsManager) context.getSystemService(Context.APP_OPS_SERVICE);
        if (appOps == null) return false;
        int mode;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            mode = appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.getPackageName());
        } else {
            mode = appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.getPackageName());
        }
        if (mode == AppOpsManager.MODE_DEFAULT) {
            return context.checkCallingOrSelfPermission("android.permission.PACKAGE_USAGE_STATS")
                    == PackageManager.PERMISSION_GRANTED;
        }
        return mode == AppOpsManager.MODE_ALLOWED;
    }

    public static List<DetectedSleepSession> detectSleepSessions(
            Context context,
            int lookbackHours,
            int minSleepMinutes,
            int mergeGapMinutes,
            int startDelayMinutes,
            int minEndedAgoMinutes) {
        return detectWithDiagnostics(
                context, lookbackHours, minSleepMinutes, mergeGapMinutes, startDelayMinutes, minEndedAgoMinutes
        ).sessions;
    }

    public static SleepDetectionDiagnostics detectWithDiagnostics(
            Context context,
            int lookbackHours,
            int minSleepMinutes,
            int mergeGapMinutes,
            int startDelayMinutes,
            int minEndedAgoMinutes) {
        SleepDetectionDiagnostics emptyDiag = new SleepDetectionDiagnostics(
                0, 0, 0, 0, false, Collections.emptyList(), Collections.emptyList());
        if (!hasUsageStatsPermission(context)) return emptyDiag;

        UsageStatsManager usageStatsManager =
                (UsageStatsManager) context.getSystemService(Context.USAGE_STATS_SERVICE);
        if (usageStatsManager == null) return emptyDiag;

        long now = System.currentTimeMillis();
        long beginTime = now - lookbackHours * 3_600_000L;
        UsageEvents events = usageStatsManager.queryEvents(beginTime, now);
        if (events == null) return emptyDiag;

        List<RawInterval> rawList = new ArrayList<>();
        Long currentOffStart = null;
        int screenOffEvents = 0;
        int screenOnEvents = 0;
        int unlockEvents = 0;
        int foregroundEvents = 0;
        UsageEvents.Event event = new UsageEvents.Event();

        while (events.hasNextEvent()) {
            events.getNextEvent(event);
            long ts = event.getTimeStamp();
            int type = event.getEventType();
            if (type == EVENT_SCREEN_NON_INTERACTIVE) {
                screenOffEvents++;
                if (currentOffStart == null) {
                    currentOffStart = ts;
                }
            } else if (type == EVENT_SCREEN_INTERACTIVE) {
                screenOnEvents++;
                if (currentOffStart != null && ts > currentOffStart) {
                    rawList.add(new RawInterval(currentOffStart, ts, false, false, 0));
                }
                currentOffStart = null;
            } else if (type == EVENT_KEYGUARD_HIDDEN) {
                unlockEvents++;
                if (currentOffStart != null && ts > currentOffStart) {
                    rawList.add(new RawInterval(currentOffStart, ts, true, false, 0));
                    currentOffStart = null;
                } else if (!rawList.isEmpty()) {
                    rawList.get(rawList.size() - 1).wokeWithUnlock = true;
                }
            } else if (type == EVENT_MOVE_TO_FOREGROUND) {
                foregroundEvents++;
                if (currentOffStart == null && !rawList.isEmpty() && !isSystemNoisePackage(event.getPackageName())) {
                    rawList.get(rawList.size() - 1).wokeWithUserApp = true;
                }
            }
        }

        boolean hasUnlockEvents = unlockEvents > 0;
        if (rawList.isEmpty()) {
            return new SleepDetectionDiagnostics(
                    screenOffEvents, screenOnEvents, unlockEvents, foregroundEvents,
                    hasUnlockEvents, Collections.emptyList(), Collections.emptyList());
        }

        // 1. 通知や持ち上げ点灯など（ロック解除なしで5分以内の一時点灯）の区間をシームレス結合
        List<RawInterval> seamless = new ArrayList<>();
        for (RawInterval interval : rawList) {
            RawInterval prev = seamless.isEmpty() ? null : seamless.get(seamless.size() - 1);
            boolean prevDidWake = prev != null && (hasUnlockEvents ? prev.wokeWithUnlock : prev.wokeWithUserApp);
            if (prev != null && !prevDidWake) {
                long gap = interval.startMs - prev.endMs;
                if (gap >= 0L && gap <= NOTIFICATION_WAKE_MAX_MS) {
                    prev.endMs = interval.endMs;
                    prev.wokeWithUnlock = interval.wokeWithUnlock;
                    prev.wokeWithUserApp = interval.wokeWithUserApp;
                    continue;
                }
            }
            seamless.add(interval.copy());
        }

        // 2. 極小区間（5分未満）のみ結合前に除外
        List<RawInterval> nonTiny = new ArrayList<>();
        for (RawInterval iv : seamless) {
            if (iv.endMs - iv.startMs >= MIN_SEGMENT_BEFORE_MERGE_MS) {
                nonTiny.add(iv);
            }
        }
        if (nonTiny.isEmpty()) {
            return new SleepDetectionDiagnostics(
                    screenOffEvents, screenOnEvents, unlockEvents, foregroundEvents,
                    hasUnlockEvents, Collections.emptyList(), Collections.emptyList());
        }

        // 3. 深夜の一時的なスマホ確認（mergeGapMinutes以内）を1つの睡眠に結合
        List<RawInterval> merged = new ArrayList<>();
        long mergeGapMaxMs = mergeGapMinutes * 60_000L;
        long maxSpanMs = MAX_SPAN_MINUTES * 60_000L;
        int maxMergedAwakeMin = Math.max(mergeGapMinutes * 2, 60);

        for (RawInterval seg : nonTiny) {
            RawInterval prev = merged.isEmpty() ? null : merged.get(merged.size() - 1);
            if (prev != null) {
                long gapMs = seg.startMs - prev.endMs;
                long combinedSpanMs = seg.endMs - prev.startMs;
                int gapMin = Math.max(0, (int) Math.round(gapMs / 60_000.0));
                boolean hasAnchor = (prev.endMs - prev.startMs) >= MIN_ANCHOR_SEGMENT_MS
                        || (seg.endMs - seg.startMs) >= MIN_ANCHOR_SEGMENT_MS;
                if (gapMs >= 0L && gapMs <= mergeGapMaxMs
                        && combinedSpanMs >= 1L && combinedSpanMs <= maxSpanMs
                        && hasAnchor
                        && prev.awakeMinutes + gapMin <= maxMergedAwakeMin) {
                    prev.endMs = seg.endMs;
                    prev.awakeMinutes += gapMin;
                    prev.wokeWithUnlock = seg.wokeWithUnlock;
                    prev.wokeWithUserApp = seg.wokeWithUserApp;
                    continue;
                }
            }
            merged.add(seg.copy());
        }

        // 4. 置いてからの待機時間を差し引き、候補を構築して最小睡眠・終了経過でフィルタ
        long delayMs = Math.max(0, Math.min(60, startDelayMinutes)) * 60_000L;
        long endCutoff = now - minEndedAgoMinutes * 60_000L;
        List<ScreenOffCandidate> candidates = new ArrayList<>();
        for (RawInterval seg : merged) {
            long adjStart = seg.startMs + delayMs;
            if (adjStart >= seg.endMs) continue;
            int totalMin = (int) Math.round((seg.endMs - adjStart) / 60_000.0);
            int durationMin = totalMin - seg.awakeMinutes;
            if (totalMin >= 1 && totalMin <= MAX_SPAN_MINUTES && durationMin > 0) {
                candidates.add(new ScreenOffCandidate(
                        adjStart,
                        seg.endMs,
                        durationMin,
                        seg.awakeMinutes,
                        durationMin >= minSleepMinutes,
                        seg.endMs <= endCutoff
                ));
            }
        }
        candidates.sort((a, b) -> Integer.compare(b.durationMinutes, a.durationMinutes));

        List<DetectedSleepSession> sessions = new ArrayList<>();
        for (ScreenOffCandidate c : candidates) {
            if (c.passedMinSleep && c.passedEndCutoff) {
                sessions.add(new DetectedSleepSession(c.startMs, c.endMs, c.durationMinutes, c.awakeMinutes));
            }
        }
        sessions.sort(Comparator.comparingLong((DetectedSleepSession s) -> s.endMs).reversed());

        return new SleepDetectionDiagnostics(
                screenOffEvents, screenOnEvents, unlockEvents, foregroundEvents,
                hasUnlockEvents, candidates, sessions);
    }
}
