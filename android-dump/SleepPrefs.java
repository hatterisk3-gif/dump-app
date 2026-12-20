package dev.dumpapp.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import java.net.URI;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

public final class SleepPrefs {
    private static final String PREFS_NAME = "dump_sleep_sensor_prefs";
    private static final String KEY_TOKEN = "webhook_token";
    private static final String KEY_ENDPOINT = "endpoint_url";
    private static final String KEY_AUTO_SYNC = "auto_sync_enabled";
    private static final String KEY_MIN_SLEEP = "min_sleep_minutes";
    private static final String KEY_MERGE_GAP = "merge_gap_minutes";
    private static final String KEY_START_DELAY = "start_delay_minutes";
    private static final String KEY_LAST_SYNC_AT = "last_sync_at";
    private static final String KEY_LAST_SYNC_MSG = "last_sync_message";
    private static final String KEY_LAST_VOICE_COMMIT_AT = "last_voice_commit_at";
    private static final String KEY_SENT_SESSIONS = "sent_sessions_json";
    private static final String KEY_LOGS = "logs_json";

    public static final String DEFAULT_ENDPOINT = "https://dump-media.hatterisk3.workers.dev/sleep";
    private static final long RETENTION_MS = 60L * 24L * 60L * 60L * 1000L;
    private static final int MAX_LOGS = 15;
    private static final int MAX_SENT = 300;

    private static final ZoneId JST_ZONE = ZoneId.of("Asia/Tokyo");
    private static final DateTimeFormatter LOG_TIME_FMT = DateTimeFormatter.ofPattern("MM/dd HH:mm:ss");

    private SleepPrefs() {}

    public static final class SentSession {
        public final long startMs;
        public final long endMs;
        public final long sentAt;

        public SentSession(long startMs, long endMs, long sentAt) {
            this.startMs = startMs;
            this.endMs = endMs;
            this.sentAt = sentAt;
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(max, value));
    }

    private static String sanitizeEndpoint(String raw) {
        if (raw == null) return DEFAULT_ENDPOINT;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return DEFAULT_ENDPOINT;
        try {
            URI uri = URI.create(trimmed);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if ("https".equalsIgnoreCase(scheme) && host != null && !host.isEmpty()) {
                return trimmed;
            }
        } catch (IllegalArgumentException ignored) {
        }
        return DEFAULT_ENDPOINT;
    }

    public static String getToken(Context context) {
        String v = prefs(context).getString(KEY_TOKEN, "");
        return v == null ? "" : v.trim();
    }

    public static void setToken(Context context, String token) {
        String clean = token == null ? "" : token.trim();
        prefs(context).edit().putString(KEY_TOKEN, clean).apply();
    }

    public static String getEndpointUrl(Context context) {
        String v = prefs(context).getString(KEY_ENDPOINT, DEFAULT_ENDPOINT);
        return sanitizeEndpoint(v);
    }

    public static void setEndpointUrl(Context context, String url) {
        prefs(context).edit().putString(KEY_ENDPOINT, sanitizeEndpoint(url)).apply();
    }

    public static boolean isAutoSyncEnabled(Context context) {
        return prefs(context).getBoolean(KEY_AUTO_SYNC, true);
    }

    public static void setAutoSyncEnabled(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_AUTO_SYNC, enabled).apply();
    }

    public static int getMinSleepMinutes(Context context) {
        return clamp(prefs(context).getInt(KEY_MIN_SLEEP, 120), 30, 480);
    }

    public static void setMinSleepMinutes(Context context, int minutes) {
        prefs(context).edit().putInt(KEY_MIN_SLEEP, clamp(minutes, 30, 480)).apply();
    }

    public static int getMergeGapMinutes(Context context) {
        return clamp(prefs(context).getInt(KEY_MERGE_GAP, 30), 0, 120);
    }

    public static void setMergeGapMinutes(Context context, int minutes) {
        prefs(context).edit().putInt(KEY_MERGE_GAP, clamp(minutes, 0, 120)).apply();
    }

    public static int getStartDelayMinutes(Context context) {
        return clamp(prefs(context).getInt(KEY_START_DELAY, 0), 0, 60);
    }

    public static void setStartDelayMinutes(Context context, int minutes) {
        prefs(context).edit().putInt(KEY_START_DELAY, clamp(minutes, 0, 60)).apply();
    }

    public static boolean applyRemoteConfig(Context context, SleepApiClient.RemoteSleepConfig config) {
        if (config == null) return false;
        int newMin = clamp(config.minAutoMinutes, 30, 480);
        int newGap = clamp(config.mergeGapMinutes, 0, 120);
        int newDelay = clamp(config.startDelayMinutes, 0, 60);
        boolean changed = getMinSleepMinutes(context) != newMin
                || getMergeGapMinutes(context) != newGap
                || getStartDelayMinutes(context) != newDelay;
        if (changed) {
            prefs(context).edit()
                    .putInt(KEY_MIN_SLEEP, newMin)
                    .putInt(KEY_MERGE_GAP, newGap)
                    .putInt(KEY_START_DELAY, newDelay)
                    .apply();
        }
        return changed;
    }

    public static long getLastSyncAt(Context context) {
        return prefs(context).getLong(KEY_LAST_SYNC_AT, 0L);
    }

    public static String getLastSyncMessage(Context context) {
        String v = prefs(context).getString(KEY_LAST_SYNC_MSG, "");
        return v == null ? "" : v;
    }

    public static void setLastSyncResult(Context context, long timestampMs, String message) {
        prefs(context).edit()
                .putLong(KEY_LAST_SYNC_AT, timestampMs)
                .putString(KEY_LAST_SYNC_MSG, message == null ? "" : message)
                .apply();
    }

    public static long getLastVoiceCommitAt(Context context) {
        return prefs(context).getLong(KEY_LAST_VOICE_COMMIT_AT, 0L);
    }

    public static void markVoiceCommitNow(Context context) {
        prefs(context).edit().putLong(KEY_LAST_VOICE_COMMIT_AT, System.currentTimeMillis()).apply();
    }

    public static void clearSession(Context context) {
        prefs(context).edit().remove(KEY_TOKEN).apply();
    }

    public static List<SentSession> getSentSessions(Context context) {
        String raw = prefs(context).getString(KEY_SENT_SESSIONS, "[]");
        if (raw == null) raw = "[]";
        long cutoff = System.currentTimeMillis() - RETENTION_MS;
        List<SentSession> result = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                long startMs = obj.optLong("startMs", 0L);
                long endMs = obj.optLong("endMs", 0L);
                long sentAt = obj.optLong("sentAt", 0L);
                if (startMs > 0L && endMs > startMs && sentAt >= cutoff) {
                    result.add(new SentSession(startMs, endMs, sentAt));
                }
            }
        } catch (Exception ignored) {
        }
        return result;
    }

    public static boolean isSessionSent(Context context, long startMs, long endMs) {
        List<SentSession> sessions = getSentSessions(context);
        long candLen = Math.max(1L, endMs - startMs);
        for (SentSession s : sessions) {
            boolean nearExact = Math.abs(s.startMs - startMs) <= 120_000L
                    && Math.abs(s.endMs - endMs) <= 120_000L;
            if (nearExact) return true;

            long overlapStart = Math.max(s.startMs, startMs);
            long overlapEnd = Math.min(s.endMs, endMs);
            if (overlapEnd <= overlapStart) continue;

            double overlapMs = (double) (overlapEnd - overlapStart);
            long sentLen = Math.max(1L, s.endMs - s.startMs);
            if ((overlapMs / candLen) >= 0.8 || (overlapMs / sentLen) >= 0.8) {
                return true;
            }
        }
        return false;
    }

    public static void markSessionSent(Context context, long startMs, long endMs) {
        long now = System.currentTimeMillis();
        List<SentSession> list = getSentSessions(context);
        list.add(new SentSession(startMs, endMs, now));
        int from = Math.max(0, list.size() - MAX_SENT);
        JSONArray arr = new JSONArray();
        for (int i = from; i < list.size(); i++) {
            SentSession item = list.get(i);
            try {
                arr.put(new JSONObject()
                        .put("startMs", item.startMs)
                        .put("endMs", item.endMs)
                        .put("sentAt", item.sentAt));
            } catch (Exception ignored) {
            }
        }
        prefs(context).edit().putString(KEY_SENT_SESSIONS, arr.toString()).apply();
    }

    public static void clearSentSessions(Context context) {
        prefs(context).edit().remove(KEY_SENT_SESSIONS).apply();
    }

    public static void appendLog(Context context, String message) {
        String ts = Instant.now().atZone(JST_ZONE).format(LOG_TIME_FMT);
        String line = "[" + ts + "] " + (message == null ? "" : message);
        List<String> logs = getLogs(context);
        logs.add(0, line);
        JSONArray arr = new JSONArray();
        int count = Math.min(MAX_LOGS, logs.size());
        for (int i = 0; i < count; i++) {
            arr.put(logs.get(i));
        }
        prefs(context).edit().putString(KEY_LOGS, arr.toString()).apply();
    }

    public static List<String> getLogs(Context context) {
        String raw = prefs(context).getString(KEY_LOGS, "[]");
        if (raw == null) raw = "[]";
        List<String> out = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                String s = arr.optString(i, "");
                if (s != null && !s.isEmpty()) out.add(s);
            }
        } catch (Exception ignored) {
        }
        return out;
    }
}
