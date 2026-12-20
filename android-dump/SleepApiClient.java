package dev.dumpapp.mobile;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import org.json.JSONObject;

public final class SleepApiClient {
    private static final ZoneId JST_ZONE = ZoneId.of("Asia/Tokyo");
    private static final DateTimeFormatter ISO_FORMATTER = DateTimeFormatter.ISO_OFFSET_DATE_TIME;

    private SleepApiClient() {}

    public static final class RemoteSleepConfig {
        public final int minAutoMinutes;
        public final int mergeGapMinutes;
        public final int startDelayMinutes;

        public RemoteSleepConfig(int minAutoMinutes, int mergeGapMinutes, int startDelayMinutes) {
            this.minAutoMinutes = minAutoMinutes;
            this.mergeGapMinutes = mergeGapMinutes;
            this.startDelayMinutes = startDelayMinutes;
        }
    }

    public static final class ApiCallResult {
        public final boolean ok;
        public final String message;
        public final boolean retryable;
        public final RemoteSleepConfig remoteConfig;

        public ApiCallResult(boolean ok, String message, boolean retryable, RemoteSleepConfig remoteConfig) {
            this.ok = ok;
            this.message = message;
            this.retryable = retryable;
            this.remoteConfig = remoteConfig;
        }
    }

    private static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(max, value));
    }

    public static String toIsoJst(long epochMs) {
        return Instant.ofEpochMilli(epochMs).atZone(JST_ZONE).format(ISO_FORMATTER);
    }

    public static ApiCallResult sendPing(String endpointUrl, String token) {
        if (token == null || token.trim().isEmpty()) {
            return new ApiCallResult(false, "トークンが未設定です", false, null);
        }
        try {
            String base = endpointUrl.trim();
            String sep = base.contains("?") ? "&" : "?";
            String fullUrl = base + sep + "token=" + URLEncoder.encode(token.trim(), "UTF-8") + "&event=ping";
            return executeGet(fullUrl);
        } catch (Exception e) {
            return new ApiCallResult(false, "URLエラー: " + safeMsg(e), false, null);
        }
    }

    public static ApiCallResult fetchConfig(String endpointUrl, String token) {
        if (token == null || token.trim().isEmpty()) {
            return new ApiCallResult(false, "トークンが未設定です", false, null);
        }
        try {
            String base = endpointUrl.trim();
            String sep = base.contains("?") ? "&" : "?";
            String fullUrl = base + sep + "token=" + URLEncoder.encode(token.trim(), "UTF-8") + "&event=config";
            return executeGet(fullUrl);
        } catch (Exception e) {
            return new ApiCallResult(false, "URLエラー: " + safeMsg(e), false, null);
        }
    }

    public static ApiCallResult updateConfig(
            String endpointUrl,
            String token,
            int minAutoMinutes,
            int mergeGapMinutes,
            int startDelayMinutes) {
        if (token == null || token.trim().isEmpty()) {
            return new ApiCallResult(false, "トークンが未設定です", false, null);
        }
        try {
            JSONObject body = new JSONObject()
                    .put("token", token.trim())
                    .put("event", "update_config")
                    .put("minAutoMinutes", clamp(minAutoMinutes, 30, 480))
                    .put("mergeGapMinutes", clamp(mergeGapMinutes, 0, 120))
                    .put("startDelayMinutes", clamp(startDelayMinutes, 0, 60));
            return executePostJson(endpointUrl.trim(), body.toString());
        } catch (Exception e) {
            return new ApiCallResult(false, "通信エラー: " + safeMsg(e), true, null);
        }
    }

    public static ApiCallResult sendSleepRecord(
            String endpointUrl,
            String token,
            SleepUsageDetector.DetectedSleepSession session) {
        if (token == null || token.trim().isEmpty()) {
            return new ApiCallResult(false, "トークンが未設定です", false, null);
        }
        try {
            JSONObject body = new JSONObject()
                    .put("token", token.trim())
                    .put("event", "record")
                    .put("startAt", toIsoJst(session.startMs))
                    .put("endAt", toIsoJst(session.endMs))
                    .put("source", "auto_screen");
            if (session.awakeMinutes > 0) {
                body.put("memo", "途中覚醒 " + session.awakeMinutes + "分（自動結合）");
            }
            return executePostJson(endpointUrl.trim(), body.toString());
        } catch (Exception e) {
            return new ApiCallResult(false, "通信エラー: " + safeMsg(e), true, null);
        }
    }

    private static ApiCallResult executeGet(String urlStr) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(15000);
            return parseResponse(conn);
        } catch (Exception e) {
            return new ApiCallResult(false, "通信エラー: " + safeMsg(e), true, null);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static ApiCallResult executePostJson(String urlStr, String jsonBody) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(15000);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            try (OutputStreamWriter writer = new OutputStreamWriter(conn.getOutputStream(), StandardCharsets.UTF_8)) {
                writer.write(jsonBody);
                writer.flush();
            }
            return parseResponse(conn);
        } catch (Exception e) {
            return new ApiCallResult(false, "通信エラー: " + safeMsg(e), true, null);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static ApiCallResult parseResponse(HttpURLConnection conn) throws Exception {
        int code = conn.getResponseCode();
        InputStream stream = (code >= 200 && code <= 299) ? conn.getInputStream() : conn.getErrorStream();
        String text = "";
        if (stream != null) {
            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                char[] buf = new char[2048];
                int n;
                while ((n = reader.read(buf)) != -1) {
                    sb.append(buf, 0, n);
                }
            }
            text = sb.toString();
        }
        JSONObject json = null;
        if (!text.trim().isEmpty()) {
            try {
                json = new JSONObject(text);
            } catch (Exception ignored) {
            }
        }
        if (code >= 200 && code <= 299 && json != null && json.optBoolean("ok", false)) {
            RemoteSleepConfig remoteCfg = null;
            if (json.has("minAutoMinutes") && !json.isNull("minAutoMinutes")
                    && json.has("mergeGapMinutes") && !json.isNull("mergeGapMinutes")) {
                remoteCfg = new RemoteSleepConfig(
                        clamp(json.optInt("minAutoMinutes", 120), 30, 480),
                        clamp(json.optInt("mergeGapMinutes", 30), 0, 120),
                        clamp(json.optInt("startDelayMinutes", 0), 0, 60)
                );
            }
            return new ApiCallResult(true, "OK", false, remoteCfg);
        }
        String errMsg = null;
        if (json != null) {
            String candidate = json.optString("error", "");
            if (candidate != null && !candidate.trim().isEmpty()) errMsg = candidate;
        }
        if (errMsg == null) errMsg = "HTTP " + code;
        boolean retryable = code >= 500 || code == 429;
        return new ApiCallResult(false, errMsg, retryable, null);
    }

    private static String safeMsg(Exception e) {
        String m = e.getMessage();
        return (m == null || m.trim().isEmpty()) ? "unknown" : m;
    }
}
