package com.qorvyntara.ads

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.annotation.WorkerThread
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

data class PrivacyConsent(
    val gdprApplies: Boolean = false,
    val gdprConsentString: String? = null,
    val dpdpConsent: Boolean = false,
    val coppaChildDirected: Boolean = false,
)

data class QorvyntaraAdsConfig(
    val apiBaseUrl: String,
    val appId: String,
    val apiKey: String,
    val testMode: Boolean = false,
    val requestTimeoutMs: Int = 10_000,
    val maxRetries: Int = 2,
    val consent: PrivacyConsent = PrivacyConsent(),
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

data class MediationWaterfallEntry(
    val provider: String,
    val placementId: String,
    val appKeyOrId: String?,
    val priority: Int,
    val ecpmFloor: Double,
)

data class AdResponse(
    val adId: String,
    val adUnitId: String,
    val format: String,
    val creative: AdCreative?,
    val impressionUrl: String,
    val clickUrl: String,
    val rewardUrl: String? = null,
    val isTestAd: Boolean = false,
    val nonPersonalized: Boolean = false,
    val mediationWaterfall: List<MediationWaterfallEntry> = emptyList(),
)

class QorvyntaraAds private constructor(private val config: QorvyntaraAdsConfig) {
    private val executor = Executors.newCachedThreadPool()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val cache = ConcurrentHashMap<String, AdResponse>()

    fun loadAd(request: AdRequest, callback: (Result<AdResponse>) -> Unit) {
        executor.execute {
            val result = runCatching { requestAdWithRetry(request) }
            result.onSuccess { cache[cacheKey(request)] = it }
            mainHandler.post { callback(result) }
        }
    }

    fun trackImpression(ad: AdResponse, callback: ((Result<Unit>) -> Unit)? = null) {
        fireTrackingUrl(ad.impressionUrl, callback)
    }

    fun trackClick(ad: AdResponse, callback: ((Result<Unit>) -> Unit)? = null) {
        fireTrackingUrl(ad.clickUrl, callback)
    }

    fun trackReward(ad: AdResponse, callback: ((Result<Unit>) -> Unit)? = null) {
        val url = ad.rewardUrl ?: run {
            callback?.let { mainHandler.post { it(Result.failure(IllegalStateException("No rewardUrl on ad"))) } }
            return
        }
        fireTrackingUrl(url, callback)
    }

    fun cachedAd(request: AdRequest): AdResponse? = cache[cacheKey(request)]

    fun clearCache() = cache.clear()

    private fun fireTrackingUrl(url: String, callback: ((Result<Unit>) -> Unit)?) {
        if (url.isBlank()) return
        executor.execute {
            val result = runCatching {
                val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = config.requestTimeoutMs
                    readTimeout = config.requestTimeoutMs
                }
                try {
                    val code = conn.responseCode
                    if (code !in 200..399) throw IllegalStateException("Tracking failed with HTTP $code")
                } finally {
                    conn.disconnect()
                }
            }
            callback?.let { cb -> mainHandler.post { cb(result) } }
        }
    }

    @WorkerThread
    private fun requestAdWithRetry(request: AdRequest): AdResponse {
        var lastError: Throwable? = null
        val attempts = config.maxRetries.coerceAtLeast(0) + 1
        for (attempt in 0 until attempts) {
            try {
                return requestAd(request)
            } catch (err: Throwable) {
                lastError = err
                if (attempt + 1 < attempts) {
                    Thread.sleep(150L * (attempt + 1))
                }
            }
        }
        throw lastError ?: IllegalStateException("Ad request failed")
    }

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
            setRequestProperty("x-admost-sdk-version", "android-0.2.0")
        }
        val payload = JSONObject().apply {
            put("appId", config.appId)
            put("adUnitId", request.adUnitId)
            put("format", request.format)
            put("testMode", config.testMode)
            put("consent", JSONObject().apply {
                put("gdprApplies", config.consent.gdprApplies)
                config.consent.gdprConsentString?.let { put("gdprConsentString", it) }
                put("dpdpConsent", config.consent.dpdpConsent)
                put("coppaChildDirected", config.consent.coppaChildDirected)
            })
        }
        connection.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
        val status = connection.responseCode
        val body = (if (status in 200..299) connection.inputStream else connection.errorStream)
            ?.bufferedReader()?.use { it.readText() }.orEmpty()
        connection.disconnect()
        if (status !in 200..299) throw IllegalStateException("Ad request failed with HTTP $status")

        val root = JSONObject(body).optJSONObject("data") ?: JSONObject(body)
        val waterfall = parseWaterfall(root.optJSONArray("mediationWaterfall"))
        if (!root.optBoolean("success", false)) {
            if (waterfall.isNotEmpty()) {
                return AdResponse(
                    adId = root.optString("adId", ""),
                    adUnitId = root.optString("adUnitId", request.adUnitId),
                    format = root.optString("format", request.format),
                    creative = null,
                    impressionUrl = "",
                    clickUrl = "",
                    isTestAd = false,
                    nonPersonalized = root.optBoolean("nonPersonalized", false),
                    mediationWaterfall = waterfall,
                )
            }
            throw IllegalStateException(root.optString("noFillReason", "No eligible ad"))
        }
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
            rewardUrl = tracking.optString("rewardUrl").ifBlank { null },
            isTestAd = root.optBoolean("isTestAd", false),
            nonPersonalized = root.optBoolean("nonPersonalized", false),
            mediationWaterfall = waterfall,
        )
    }

    private fun parseWaterfall(array: JSONArray?): List<MediationWaterfallEntry> {
        if (array == null) return emptyList()
        return (0 until array.length()).mapNotNull { idx ->
            val obj = array.optJSONObject(idx) ?: return@mapNotNull null
            MediationWaterfallEntry(
                provider = obj.optString("provider"),
                placementId = obj.optString("placementId"),
                appKeyOrId = obj.optString("appKeyOrId").ifBlank { null },
                priority = obj.optInt("priority", 10),
                ecpmFloor = obj.optDouble("ecpmFloor", 0.0),
            )
        }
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
