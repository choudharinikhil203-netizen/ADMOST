package com.admost.sdk.network

import android.os.Handler
import android.os.Looper
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class AdmostHttpClient(private val baseUrl: String) {
    private val executor = Executors.newFixedThreadPool(4)
    private val mainHandler = Handler(Looper.getMainLooper())

    fun post(
        endpoint: String,
        body: JSONObject,
        onSuccess: (JSONObject) -> Unit,
        onError: (String) -> Unit
    ) {
        executor.execute {
            var connection: HttpURLConnection? = null
            try {
                val url = URL("$baseUrl$endpoint")
                connection = url.openConnection() as HttpURLConnection
                connection.requestMethod = "POST"
                connection.setRequestProperty("Content-Type", "application/json")
                connection.setRequestProperty("Accept", "application/json")
                connection.connectTimeout = 10000
                connection.readTimeout = 10000
                connection.doOutput = true

                val writer = OutputStreamWriter(connection.outputStream)
                writer.write(body.toString())
                writer.flush()
                writer.close()

                val responseCode = connection.responseCode
                val stream = if (responseCode in 200..299) connection.inputStream else connection.errorStream
                val reader = BufferedReader(InputStreamReader(stream))
                val responseStr = reader.readText()
                reader.close()

                if (responseCode in 200..299) {
                    val jsonResponse = JSONObject(responseStr)
                    mainHandler.post { onSuccess(jsonResponse) }
                } else {
                    mainHandler.post { onError("HTTP $responseCode: $responseStr") }
                }
            } catch (e: Exception) {
                mainHandler.post { onError(e.message ?: "Network error") }
            } finally {
                connection?.disconnect()
            }
        }
    }

    fun fireAndForget(urlStr: String) {
        if (urlStr.isBlank()) return
        executor.execute {
            try {
                val url = URL(urlStr)
                val connection = url.openConnection() as HttpURLConnection
                connection.requestMethod = "GET"
                connection.connectTimeout = 5000
                connection.readTimeout = 5000
                connection.responseCode // Triggers network request
                connection.disconnect()
            } catch (_: Exception) {
                // Silently ignore fire-and-forget telemetry failures
            }
        }
    }

    fun get(
        urlStr: String,
        onSuccess: (String) -> Unit,
        onError: (String) -> Unit
    ) {
        executor.execute {
            var connection: HttpURLConnection? = null
            try {
                connection = URL(urlStr).openConnection() as HttpURLConnection
                connection.requestMethod = "GET"
                connection.connectTimeout = 10000
                connection.readTimeout = 30000
                val responseCode = connection.responseCode
                val stream = if (responseCode in 200..299) connection.inputStream else connection.errorStream
                val response = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
                if (responseCode in 200..299) {
                    mainHandler.post { onSuccess(response) }
                } else {
                    mainHandler.post { onError("HTTP $responseCode: $response") }
                }
            } catch (e: Exception) {
                mainHandler.post { onError(e.message ?: "Network error") }
            } finally {
                connection?.disconnect()
            }
        }
    }

    fun getBitmap(
        urlStr: String,
        onSuccess: (Bitmap) -> Unit,
        onError: (String) -> Unit
    ) {
        executor.execute {
            var connection: HttpURLConnection? = null
            try {
                connection = URL(urlStr).openConnection() as HttpURLConnection
                connection.requestMethod = "GET"
                connection.connectTimeout = 10000
                connection.readTimeout = 30000
                val responseCode = connection.responseCode
                if (responseCode !in 200..299) {
                    throw IllegalStateException("HTTP $responseCode while loading creative")
                }
                val bitmap = connection.inputStream.use { BitmapFactory.decodeStream(it) }
                    ?: throw IllegalStateException("Creative is not a supported image")
                mainHandler.post { onSuccess(bitmap) }
            } catch (e: Exception) {
                mainHandler.post { onError(e.message ?: "Creative download failed") }
            } finally {
                connection?.disconnect()
            }
        }
    }
}
