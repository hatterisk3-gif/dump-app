package dev.dumpapp.sleepsensor

import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

data class RemoteSleepConfig(
    val minAutoMinutes: Int,
    val mergeGapMinutes: Int,
    val startDelayMinutes: Int = 0
)

data class ApiCallResult(
    val ok: Boolean,
    val message: String,
    val retryable: Boolean = false,
    val remoteConfig: RemoteSleepConfig? = null
)

object SleepApiClient {
    private val jstZone = ZoneId.of("Asia/Tokyo")
    private val isoFormatter = DateTimeFormatter.ISO_OFFSET_DATE_TIME

    fun toIsoJst(epochMs: Long): String =
        Instant.ofEpochMilli(epochMs).atZone(jstZone).format(isoFormatter)

    fun sendPing(endpointUrl: String, token: String): ApiCallResult {
        if (token.isBlank()) {
            return ApiCallResult(false, "トークンが未設定です")
        }
        val sep = if (endpointUrl.contains("?")) "&" else "?"
        val fullUrl = endpointUrl.trim() + sep +
            "token=" + URLEncoder.encode(token.trim(), "UTF-8") +
            "&event=ping"
        return executeGet(fullUrl)
    }

    fun fetchConfig(endpointUrl: String, token: String): ApiCallResult {
        if (token.isBlank()) {
            return ApiCallResult(false, "トークンが未設定です")
        }
        val sep = if (endpointUrl.contains("?")) "&" else "?"
        val fullUrl = endpointUrl.trim() + sep +
            "token=" + URLEncoder.encode(token.trim(), "UTF-8") +
            "&event=config"
        return executeGet(fullUrl)
    }

    fun updateConfig(
        endpointUrl: String,
        token: String,
        minAutoMinutes: Int,
        mergeGapMinutes: Int,
        startDelayMinutes: Int
    ): ApiCallResult {
        if (token.isBlank()) {
            return ApiCallResult(false, "トークンが未設定です")
        }
        val body = JSONObject()
            .put("token", token.trim())
            .put("event", "update_config")
            .put("minAutoMinutes", minAutoMinutes.coerceIn(30, 480))
            .put("mergeGapMinutes", mergeGapMinutes.coerceIn(0, 120))
            .put("startDelayMinutes", startDelayMinutes.coerceIn(0, 60))
        return executePostJson(endpointUrl.trim(), body.toString())
    }

    fun sendSleepRecord(
        endpointUrl: String,
        token: String,
        session: DetectedSleepSession
    ): ApiCallResult {
        if (token.isBlank()) {
            return ApiCallResult(false, "トークンが未設定です")
        }
        val body = JSONObject()
            .put("token", token.trim())
            .put("event", "record")
            .put("startAt", toIsoJst(session.startMs))
            .put("endAt", toIsoJst(session.endMs))
            .put("source", "auto_screen")

        if (session.awakeMinutes > 0) {
            body.put("memo", "途中覚醒 ${session.awakeMinutes}分（自動結合）")
        }

        return executePostJson(endpointUrl.trim(), body.toString())
    }

    private fun executeGet(urlStr: String): ApiCallResult {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 15000
                readTimeout = 15000
            }
            parseResponse(conn)
        } catch (e: Exception) {
            ApiCallResult(false, "通信エラー: ${e.message ?: "unknown"}", retryable = true)
        } finally {
            conn?.disconnect()
        }
    }

    private fun executePostJson(urlStr: String, jsonBody: String): ApiCallResult {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = 15000
                readTimeout = 15000
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(jsonBody)
                writer.flush()
            }
            parseResponse(conn)
        } catch (e: Exception) {
            ApiCallResult(false, "通信エラー: ${e.message ?: "unknown"}", retryable = true)
        } finally {
            conn?.disconnect()
        }
    }

    private fun parseResponse(conn: HttpURLConnection): ApiCallResult {
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val text = if (stream != null) {
            BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
        } else {
            ""
        }
        val json = try {
            if (text.isNotBlank()) JSONObject(text) else null
        } catch (_: Exception) {
            null
        }
        if (code in 200..299 && json != null && json.optBoolean("ok", false)) {
            val remoteCfg = if (
                json.has("minAutoMinutes") && !json.isNull("minAutoMinutes") &&
                json.has("mergeGapMinutes") && !json.isNull("mergeGapMinutes")
            ) {
                RemoteSleepConfig(
                    minAutoMinutes = json.optInt("minAutoMinutes", 120).coerceIn(30, 480),
                    mergeGapMinutes = json.optInt("mergeGapMinutes", 30).coerceIn(0, 120),
                    startDelayMinutes = json.optInt("startDelayMinutes", 0).coerceIn(0, 60)
                )
            } else {
                null
            }
            return ApiCallResult(true, "OK", remoteConfig = remoteCfg)
        }
        val errMsg = json?.optString("error")?.takeIf { it.isNotBlank() } ?: "HTTP $code"
        val retryable = code >= 500 || code == 429
        return ApiCallResult(false, errMsg, retryable = retryable)
    }
}
