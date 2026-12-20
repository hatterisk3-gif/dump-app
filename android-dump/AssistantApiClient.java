package dev.dumpapp.mobile;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

public final class AssistantApiClient {
    private static final ZoneId JST_ZONE = ZoneId.of("Asia/Tokyo");
    private static final DateTimeFormatter ISO_FORMATTER = DateTimeFormatter.ISO_OFFSET_DATE_TIME;
    private static final String DEFAULT_WORKER_ORIGIN = "https://dump-media.hatterisk3.workers.dev";

    private AssistantApiClient() {}

    public static final class ParsedAssistantAction {
        public final JSONObject raw;
        public final String type;
        public final String summary;
        public final String detail;
        public boolean selected;

        public ParsedAssistantAction(JSONObject raw, String type, String summary, String detail, boolean selected) {
            this.raw = raw;
            this.type = type;
            this.summary = summary;
            this.detail = detail;
            this.selected = selected;
        }
    }

    public static final class AssistantParseResult {
        public final boolean ok;
        public final String engine;
        public final String fallbackReason;
        public final List<ParsedAssistantAction> actions;
        public final String error;

        public AssistantParseResult(boolean ok, String engine, String fallbackReason,
                                    List<ParsedAssistantAction> actions, String error) {
            this.ok = ok;
            this.engine = engine;
            this.fallbackReason = fallbackReason;
            this.actions = actions;
            this.error = error;
        }
    }

    public static final class AssistantCommitResult {
        public final boolean ok;
        public final int savedCount;
        public final String error;

        public AssistantCommitResult(boolean ok, int savedCount, String error) {
            this.ok = ok;
            this.savedCount = savedCount;
            this.error = error;
        }
    }

    private static final class RawHttpResult {
        final boolean ok;
        final JSONObject json;
        final String error;

        RawHttpResult(boolean ok, JSONObject json, String error) {
            this.ok = ok;
            this.json = json;
            this.error = error;
        }
    }

    public static String resolveWorkerOrigin(String endpointUrl) {
        String raw = endpointUrl == null ? "" : endpointUrl.trim();
        if (raw.isEmpty()) return DEFAULT_WORKER_ORIGIN;
        try {
            URL u = new URL(raw);
            String portPart = u.getPort() != -1 ? ":" + u.getPort() : "";
            return u.getProtocol() + "://" + u.getHost() + portPart;
        } catch (Exception ignored) {
            return DEFAULT_WORKER_ORIGIN;
        }
    }

    public static AssistantParseResult parse(String endpointUrl, String token, String text) {
        if (token == null || token.trim().isEmpty()) {
            return new AssistantParseResult(false, "", null, Collections.emptyList(), "トークンが未設定です");
        }
        String cleanText = text == null ? "" : text.trim();
        if (cleanText.isEmpty()) {
            return new AssistantParseResult(false, "", null, Collections.emptyList(), "記録テキストが空です");
        }
        try {
            String origin = resolveWorkerOrigin(endpointUrl);
            String urlStr = origin + "/assistant/parse";
            String nowIso = Instant.now().atZone(JST_ZONE).format(ISO_FORMATTER);
            JSONObject body = new JSONObject()
                    .put("token", token.trim())
                    .put("text", cleanText)
                    .put("nowIso", nowIso);

            RawHttpResult resp = postJson(urlStr, body.toString(), 25000);
            if (!resp.ok || resp.json == null || !resp.json.optBoolean("ok", false)) {
                String err = extractError(resp);
                return new AssistantParseResult(false, "", null, Collections.emptyList(), err);
            }
            JSONObject json = resp.json;
            String engine = json.optString("engine", "rules");
            String fb = json.optString("fallbackReason", "");
            String fallbackReason = (fb == null || fb.trim().isEmpty() || "null".equals(fb)) ? null : fb;
            JSONArray arr = json.optJSONArray("actions");
            if (arr == null) arr = new JSONArray();
            List<ParsedAssistantAction> list = new ArrayList<>();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                list.add(new ParsedAssistantAction(
                        obj,
                        obj.optString("type", "inbox"),
                        obj.optString("summary", ""),
                        obj.optString("detail", ""),
                        obj.optBoolean("selected", true)
                ));
            }
            return new AssistantParseResult(true, engine, fallbackReason, list, "");
        } catch (Exception e) {
            return new AssistantParseResult(false, "", null, Collections.emptyList(),
                    "通信エラー: " + safeMsg(e));
        }
    }

    public static AssistantCommitResult commit(
            String endpointUrl, String token, List<ParsedAssistantAction> actions) {
        if (token == null || token.trim().isEmpty()) {
            return new AssistantCommitResult(false, 0, "トークンが未設定です");
        }
        List<ParsedAssistantAction> selected = new ArrayList<>();
        if (actions != null) {
            for (ParsedAssistantAction a : actions) {
                if (a != null && a.selected) selected.add(a);
            }
        }
        if (selected.isEmpty()) {
            return new AssistantCommitResult(false, 0, "保存する項目が選択されていません");
        }
        try {
            String origin = resolveWorkerOrigin(endpointUrl);
            String urlStr = origin + "/assistant/commit";
            JSONArray arr = new JSONArray();
            for (ParsedAssistantAction a : selected) {
                arr.put(a.raw);
            }
            JSONObject body = new JSONObject()
                    .put("token", token.trim())
                    .put("actions", arr);

            RawHttpResult resp = postJson(urlStr, body.toString(), 15000);
            if (!resp.ok || resp.json == null || !resp.json.optBoolean("ok", false)) {
                return new AssistantCommitResult(false, 0, extractError(resp));
            }
            int savedCount = resp.json.optInt("savedCount", selected.size());
            return new AssistantCommitResult(true, savedCount, "");
        } catch (Exception e) {
            return new AssistantCommitResult(false, 0, "通信エラー: " + safeMsg(e));
        }
    }

    private static RawHttpResult postJson(String urlStr, String jsonBody, int readTimeoutMs) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(readTimeoutMs);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            try (OutputStreamWriter writer = new OutputStreamWriter(conn.getOutputStream(), StandardCharsets.UTF_8)) {
                writer.write(jsonBody);
                writer.flush();
            }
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
            JSONObject parsed = null;
            if (!text.trim().isEmpty()) {
                try {
                    parsed = new JSONObject(text);
                } catch (Exception ignored) {
                }
            }
            boolean ok = code >= 200 && code <= 299;
            return new RawHttpResult(ok, parsed, ok ? "" : "HTTP " + code);
        } catch (Exception e) {
            return new RawHttpResult(false, null, "通信エラー: " + safeMsg(e));
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String extractError(RawHttpResult resp) {
        if (resp.json != null) {
            String err = resp.json.optString("error", "");
            if (err != null && !err.trim().isEmpty()) return err;
        }
        return resp.error;
    }

    private static String safeMsg(Exception e) {
        String m = e.getMessage();
        return (m == null || m.trim().isEmpty()) ? "unknown" : m;
    }
}
