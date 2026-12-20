package dev.dumpapp.mobile;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

public final class SleepSyncManager {
    private static final int JOB_ID = 4101;
    private static final long PERIOD_MS = 2L * 60L * 60L * 1000L;
    private static final AtomicBoolean SYNCING = new AtomicBoolean(false);

    private SleepSyncManager() {}

    public static final class SyncSummary {
        public final boolean ok;
        public final int sentCount;
        public final int detectedCount;
        public final String message;
        public final boolean retryable;

        public SyncSummary(boolean ok, int sentCount, int detectedCount, String message, boolean retryable) {
            this.ok = ok;
            this.sentCount = sentCount;
            this.detectedCount = detectedCount;
            this.message = message;
            this.retryable = retryable;
        }

        public JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("ok", ok);
                o.put("sentCount", sentCount);
                o.put("detectedCount", detectedCount);
                o.put("message", message == null ? "" : message);
                o.put("retryable", retryable);
            } catch (Exception ignored) {
            }
            return o;
        }
    }

    public static void scheduleOrCancelPeriodicWork(Context context) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler == null) return;
        boolean enabled = SleepPrefs.isAutoSyncEnabled(context);
        boolean hasToken = !SleepPrefs.getToken(context).isEmpty();
        if (enabled && hasToken) {
            if (scheduler.getPendingJob(JOB_ID) == null) {
                ComponentName service = new ComponentName(context, SleepSyncJobService.class);
                JobInfo info = new JobInfo.Builder(JOB_ID, service)
                        .setPeriodic(PERIOD_MS)
                        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                        .setPersisted(true)
                        .build();
                scheduler.schedule(info);
            }
        } else {
            scheduler.cancel(JOB_ID);
        }
    }

    public static SyncSummary syncNow(Context context, boolean isBackground) {
        if (!SYNCING.compareAndSet(false, true)) {
            return new SyncSummary(true, 0, 0, "同期処理が実行中です", false);
        }
        try {
            return doSyncNow(context, isBackground);
        } finally {
            SYNCING.set(false);
        }
    }

    private static SyncSummary doSyncNow(Context context, boolean isBackground) {
        long now = System.currentTimeMillis();
        if (!SleepUsageDetector.hasUsageStatsPermission(context)) {
            String msg = "使用状況へのアクセス権限がありません";
            SleepPrefs.setLastSyncResult(context, now, msg);
            if (!isBackground) SleepPrefs.appendLog(context, msg);
            return new SyncSummary(false, 0, 0, msg, false);
        }

        String token = SleepPrefs.getToken(context);
        if (token.isEmpty()) {
            String msg = "DUMPアカウント未連携です";
            SleepPrefs.setLastSyncResult(context, now, msg);
            if (!isBackground) SleepPrefs.appendLog(context, msg);
            return new SyncSummary(false, 0, 0, msg, false);
        }

        String endpoint = SleepPrefs.getEndpointUrl(context);
        SleepApiClient.ApiCallResult configRes = SleepApiClient.fetchConfig(endpoint, token);
        SleepApiClient.RemoteSleepConfig remoteCfg = configRes.remoteConfig;
        if (configRes.ok && remoteCfg != null && SleepPrefs.applyRemoteConfig(context, remoteCfg)) {
            SleepPrefs.appendLog(context,
                    "Web設定を反映: 最小" + remoteCfg.minAutoMinutes
                            + "分 / 結合" + remoteCfg.mergeGapMinutes
                            + "分 / 開始待機" + remoteCfg.startDelayMinutes + "分");
        }

        int minSleep = SleepPrefs.getMinSleepMinutes(context);
        int mergeGap = SleepPrefs.getMergeGapMinutes(context);
        int startDelay = SleepPrefs.getStartDelayMinutes(context);
        int minEndedAgo = isBackground ? 15 : 1;

        List<SleepUsageDetector.DetectedSleepSession> sessions = SleepUsageDetector.detectSleepSessions(
                context, 72, minSleep, mergeGap, startDelay, minEndedAgo);

        List<SleepUsageDetector.DetectedSleepSession> unsent = new java.util.ArrayList<>();
        for (SleepUsageDetector.DetectedSleepSession s : sessions) {
            if (!SleepPrefs.isSessionSent(context, s.startMs, s.endMs)) {
                unsent.add(s);
            }
        }
        unsent.sort((a, b) -> Long.compare(a.endMs, b.endMs));

        if (unsent.isEmpty()) {
            String msg = "新規の未送信睡眠はありません（検出 " + sessions.size() + "件）";
            SleepPrefs.setLastSyncResult(context, now, msg);
            if (!isBackground) SleepPrefs.appendLog(context, msg);
            return new SyncSummary(true, 0, sessions.size(), msg, false);
        }

        int sentCount = 0;
        for (SleepUsageDetector.DetectedSleepSession session : unsent) {
            SleepApiClient.ApiCallResult res = SleepApiClient.sendSleepRecord(endpoint, token, session);
            if (res.ok) {
                SleepPrefs.markSessionSent(context, session.startMs, session.endMs);
                sentCount++;
            } else {
                String msg = "送信エラー (" + sentCount + "/" + unsent.size() + "件完了): " + res.message;
                SleepPrefs.setLastSyncResult(context, now, msg);
                SleepPrefs.appendLog(context, msg);
                return new SyncSummary(false, sentCount, sessions.size(), msg, res.retryable);
            }
        }

        String msg = "睡眠 " + sentCount + "件をDUMPへ送信しました";
        SleepPrefs.setLastSyncResult(context, now, msg);
        SleepPrefs.appendLog(context, msg);
        return new SyncSummary(true, sentCount, sessions.size(), msg, false);
    }

    public static JSONObject buildStatusJson(Context context) {
        JSONObject o = new JSONObject();
        try {
            o.put("hasPermission", SleepUsageDetector.hasUsageStatsPermission(context));
            o.put("autoSyncEnabled", SleepPrefs.isAutoSyncEnabled(context));
            o.put("hasToken", !SleepPrefs.getToken(context).isEmpty());
            o.put("lastSyncAt", SleepPrefs.getLastSyncAt(context));
            o.put("lastSyncMessage", SleepPrefs.getLastSyncMessage(context));
            o.put("minSleepMinutes", SleepPrefs.getMinSleepMinutes(context));
            o.put("mergeGapMinutes", SleepPrefs.getMergeGapMinutes(context));
            o.put("startDelayMinutes", SleepPrefs.getStartDelayMinutes(context));
        } catch (Exception ignored) {
        }
        return o;
    }
}
