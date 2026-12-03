package com.admost.sdk

import android.content.Context
import android.os.Build
import com.admost.sdk.network.AdmostHttpClient
import org.json.JSONObject
import java.util.Locale

object Admost {
    const val SDK_VERSION = "1.0.0"

    private var initialized = false
    private var appId: String = ""
    private var testMode: Boolean = true
    private var coppaChildDirected: Boolean = false
    private var dpdpConsent: Boolean = true
    private var gdprConsentString: String? = null
    private var apiBaseUrl: String = "http://10.0.2.2:4000" // Default Android Emulator host mapping

    internal lateinit var httpClient: AdmostHttpClient

    @JvmStatic
    fun initialize(
        context: Context,
        appId: String,
        testMode: Boolean = true,
        listener: AdmostInitializationListener? = null
    ) {
        if (appId.isBlank()) {
            listener?.onInitializationFailed("Invalid App ID: cannot be blank")
            return
        }

        this.appId = appId
        this.testMode = testMode
        this.httpClient = AdmostHttpClient(apiBaseUrl)
        this.initialized = true

        listener?.onInitializationSuccess()
    }

    @JvmStatic
    fun setApiBaseUrl(url: String) {
        this.apiBaseUrl = url.trimEnd('/')
        if (this::httpClient.isInitialized) {
            this.httpClient = AdmostHttpClient(this.apiBaseUrl)
        }
    }

    @JvmStatic
    fun isInitialized(): Boolean = initialized

    @JvmStatic
    fun getAppId(): String = appId

    @JvmStatic
    fun isTestMode(): Boolean = testMode

    @JvmStatic
    fun setCoppaChildDirected(isChildDirected: Boolean) {
        this.coppaChildDirected = isChildDirected
    }

    @JvmStatic
    fun setDpdpConsent(hasConsent: Boolean) {
        this.dpdpConsent = hasConsent
    }

    @JvmStatic
    fun setGdprConsent(consentString: String) {
        this.gdprConsentString = consentString
    }

    internal fun buildDeviceContextJson(context: Context): JSONObject {
        val dm = context.resources.displayMetrics
        val deviceJson = JSONObject()
        deviceJson.put("osName", "Android")
        deviceJson.put("osVersion", Build.VERSION.RELEASE)
        deviceJson.put("androidSdkLevel", Build.VERSION.SDK_INT)
        deviceJson.put("deviceMake", Build.MANUFACTURER)
        deviceJson.put("deviceModel", Build.MODEL)
        deviceJson.put("deviceType", if (dm.widthPixels >= 1200) "TABLET" else "MOBILE")
        deviceJson.put("country", Locale.getDefault().country.ifBlank { "IN" })
        return deviceJson
    }

    internal fun buildConsentJson(): JSONObject {
        val consentJson = JSONObject()
        consentJson.put("coppaChildDirected", coppaChildDirected)
        consentJson.put("dpdpConsent", dpdpConsent)
        if (gdprConsentString != null) {
            consentJson.put("gdprConsentString", gdprConsentString)
            consentJson.put("gdprApplies", true)
        }
        return consentJson
    }
}
