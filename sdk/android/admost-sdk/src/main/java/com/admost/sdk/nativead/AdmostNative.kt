package com.admost.sdk.nativead

import android.content.Context
import com.admost.sdk.Admost
import com.admost.sdk.model.AdFormat
import com.admost.sdk.model.AdResponse
import org.json.JSONObject

class AdmostNative(
    private val context: Context,
    private val adUnitId: String
) {
    fun loadAd(onAdLoaded: (AdmostNativeAd?) -> Unit) {
        if (!Admost.isInitialized()) {
            onAdLoaded(null)
            return
        }

        val requestJson = JSONObject()
        requestJson.put("adUnitId", adUnitId)
        requestJson.put("appId", Admost.getAppId())
        requestJson.put("sdkVersion", Admost.SDK_VERSION)
        requestJson.put("format", AdFormat.NATIVE.name)
        requestJson.put("testMode", Admost.isTestMode())
        requestJson.put("device", Admost.buildDeviceContextJson(context))
        requestJson.put("consent", Admost.buildConsentJson())

        Admost.httpClient.post(
            endpoint = "/api/v1/ad/request",
            body = requestJson,
            onSuccess = { resJson ->
                val response = AdResponse.fromJson(resJson.optJSONObject("data") ?: resJson)
                if (response.success && response.creative != null) {
                    val nativeAd = AdmostNativeAd(context, response)
                    onAdLoaded(nativeAd)
                } else {
                    onAdLoaded(null)
                }
            },
            onError = {
                onAdLoaded(null)
            }
        )
    }
}
