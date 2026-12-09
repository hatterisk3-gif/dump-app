package dev.dumpapp.sleepsensor

import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

data class ParsedAssistantAction(
    val raw: JSONObject,
    val type: String,
    val summary: String,
    val detail: String,
    var selected: Boolean = true
)

data class AssistantParseResult(
    val ok: Boolean,
    val engine: String = "",
    val fallbackReason: String? = null,
    val actions: List<ParsedAssistantAction> = emptyList(),
    val error: String = ""
)

data class AssistantCommitResult(
    val ok: Boolean,
    val savedCount: Int = 0,
    val error: String = ""
)

object AssistantApiClient {
    private val jstZone = ZoneId.of("Asia/Tokyo")
    private val isoFormatter = DateTimeFormatter.ISO_OFFSET_DATE_TIME
    private const val DEFAULT_WORKER_ORIGIN = "https://dump-media.hatterisk3.workers.dev"

    fun resolveWorkerOrigin(endpointUrl: String): String {
        val raw = endpointUrl.trim()
        if (raw.isEmpty()) return DEFAULT_WORKER_ORIGIN
        return try {
            val u = URL(raw)
            val portPart = if (u.port != -1) ":${u.port}" else ""
            "${u.protocol}://${u.host}$portPart"
        } catch (_: Exception) {
            DEFAULT_WORKER_ORIGIN
        }
    }

    fun parse(endpointUrl: String, token: String, text: String): AssistantParseResult {
        if (token.isBlank()) {
            return AssistantParseResult(ok = false, error = "トークンが未設定です")
        }
        val cleanText = text.trim()
        if (cleanText.isEmpty()) {
            return AssistantParseResult(ok = false, error = "記録テキストが空です")
        }
        val origin = resolveWorkerOrigin(endpointUrl)
        val urlStr = "$origin/assistant/parse"
        val nowIso = Instant.now().atZone(jstZone).format(isoFormatter)
        val body = JSONObject()
            .put("token", token.trim())
            .put("text", cleanText)
            .put("nowIso", nowIso)

        val resp = postJson(urlStr, body.toString(), readTimeoutMs = 25000)
        if (!resp.ok || resp.json == null || !resp.json.optBoolean("ok", false)) {
            val err = resp.json?.optString("error")?.takeIf { it.isNotBlank() } ?: resp.error
            return AssistantParseResult(ok = false, error = err)
        }

        val json = resp.json
        val engine = json.optString("engine", "rules")
        val fallbackReason = json.optString("fallbackReason", "").takeIf { it.isNotBlank() && it != "null" }
        val arr = json.optJSONArray("actions") ?: JSONArray()
        val list = mutableListOf<ParsedAssistantAction>()
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            list.add(
                ParsedAssistantAction(
                    raw = obj,
                    type = obj.optString("type", "inbox"),
                    summary = obj.optString("summary", ""),
                    detail = obj.optString("detail", ""),
                    selected = obj.optBoolean("selected", true)
                )
            )
        }
        return AssistantParseResult(
            ok = true,
            engine = engine,
            fallbackReason = fallbackReason,
            actions = list
        )
    }

    fun commit(endpointUrl: String, token: String, actions: List<ParsedAssistantAction>): AssistantCommitResult {
        if (token.isBlank()) {
            return AssistantCommitResult(ok = false, error = "トークンが未設定です")
        }
        val selected = actions.filter { it.selected }
        if (selected.isEmpty()) {
            return AssistantCommitResult(ok = false, error = "保存する項目が選択されていません")
        }
        val origin = resolveWorkerOrigin(endpointUrl)
        val urlStr = "$origin/assistant/commit"
        val arr = JSONArray()
        selected.forEach { arr.put(it.raw) }
        val body = JSONObject()
            .put("token", token.trim())
            .put("actions", arr)

        val resp = postJson(urlStr, body.toString(), readTimeoutMs = 15000)
        if (!resp.ok || resp.json == null || !resp.json.optBoolean("ok", false)) {
            val err = resp.json?.optString("error")?.takeIf { it.isNotBlank() } ?: resp.error
            return AssistantCommitResult(ok = false, error = err)
        }
        val savedCount = resp.json.optInt("savedCount", selected.size)
        return AssistantCommitResult(ok = true, savedCount = savedCount)
    }

    private data class RawHttpResult(val ok: Boolean, val json: JSONObject?, val error: String)

    private fun postJson(urlStr: String, jsonBody: String, readTimeoutMs: Int): RawHttpResult {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = 15000
                readTimeout = readTimeoutMs
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(jsonBody)
                writer.flush()
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = if (stream != null) {
                BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
            } else {
                ""
            }
            val parsed = try {
                if (text.isNotBlank()) JSONObject(text) else null
            } catch (_: Exception) {
                null
            }
            RawHttpResult(code in 200..299, parsed, if (code in 200..299) "" else "HTTP $code")
        } catch (e: Exception) {
            RawHttpResult(false, null, "通信エラー: ${e.message ?: "unknown"}")
        } finally {
            conn?.disconnect()
        }
    }
}
