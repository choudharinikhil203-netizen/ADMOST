package com.qorvyntara.ads

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.annotation.WorkerThread
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

data class QorvyntaraAdsConfig(
    val apiBaseUrl: String,
    val appId: String,
    val apiKey: String,
    val testMode: Boolean = false,
    val requestTimeoutMs: Int = 10_000,
)

data class AdRequest(
    val adUnitId: String,
    val format: String,
    val country: String? = null,
)

data class AdCreative(
    val id: String,
    val title: String,
    val description: String?,
    val assetUrl: String,
    val landingUrl: String?,
    val callToAction: String?,
)

data class AdResponse(
    val adId: String,
    val adUnitId: String,
    val format: String,
    val creative: AdCreative?,
    val impressionUrl: String,
    val clickUrl: String,
    val isTestAd: Boolean,
)

class QorvyntaraAds private constructor(private val config: QorvyntaraAdsConfig) {
    private val executor = Executors.newCachedThreadPool()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val cache = ConcurrentHashMap<String, AdResponse>()

    fun loadAd(request: AdRequest, callback: (Result<AdResponse>) -> Unit) {
        executor.execute {
            val result = runCatching { requestAd(request) }
            result.onSuccess { cache[cacheKey(request)] = it }
            mainHandler.post { callback(result) }
        }
    }

    fun cachedAd(request: AdRequest): AdResponse? = cache[cacheKey(request)]

    fun clearCache() = cache.clear()

    @WorkerThread
    private fun requestAd(request: AdRequest): AdResponse {
        val endpoint = "${config.apiBaseUrl.trimEnd('/')}/api/v1/ad/request"
        val connection = (URL(endpoint).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = config.requestTimeoutMs
            readTimeout = config.requestTimeoutMs
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("x-api-key", config.apiKey)
            setRequestProperty("x-admost-app-id", config.appId)
            setRequestProperty("x-admost-sdk-version", "android-0.1.0")
        }
        val payload = JSONObject().apply {
            put("appId", config.appId)
            put("adUnitId", request.adUnitId)
            put("format", request.format)
            put("testMode", config.testMode)
            put("consent", JSONObject().apply {
                put("gdprApplies", false)
                put("dpdpConsent", false)
                put("coppaChildDirected", false)
            })
        }
        connection.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
        val status = connection.responseCode
        val body = (if (status in 200..299) connection.inputStream else connection.errorStream)
            ?.bufferedReader()?.use { it.readText() }.orEmpty()
        if (status !in 200..299) throw IllegalStateException("Ad request failed with HTTP $status")

        val root = JSONObject(body).optJSONObject("data") ?: JSONObject(body)
        if (!root.optBoolean("success", false)) throw IllegalStateException(root.optString("noFillReason", "No eligible ad"))
        val creativeJson = root.optJSONObject("creative")
        val tracking = root.optJSONObject("tracking") ?: JSONObject()
        return AdResponse(
            adId = root.getString("adId"),
            adUnitId = root.getString("adUnitId"),
            format = root.getString("format"),
            creative = creativeJson?.let {
                AdCreative(
                    id = it.getString("id"),
                    title = it.optString("title"),
                    description = it.optString("description").ifBlank { null },
                    assetUrl = it.getString("assetUrl"),
                    landingUrl = it.optString("landingUrl").ifBlank { null },
                    callToAction = it.optString("callToAction").ifBlank { null },
                )
            },
            impressionUrl = tracking.optString("impressionUrl"),
            clickUrl = tracking.optString("clickUrl"),
            isTestAd = root.optBoolean("isTestAd", false),
        )
    }

    private fun cacheKey(request: AdRequest) = "${request.adUnitId}:${request.format}"

    companion object {
        @Volatile private var instance: QorvyntaraAds? = null

        fun initialize(context: Context, config: QorvyntaraAdsConfig): QorvyntaraAds {
            require(config.apiBaseUrl.startsWith("https://") || config.apiBaseUrl.startsWith("http://10.") || config.apiBaseUrl.contains("localhost")) {
                "apiBaseUrl must use HTTPS outside local development"
            }
            return instance ?: synchronized(this) {
                instance ?: QorvyntaraAds(config).also { instance = it }
            }
        }

        fun getInstance(): QorvyntaraAds = checkNotNull(instance) { "Call QorvyntaraAds.initialize first" }
    }
}
