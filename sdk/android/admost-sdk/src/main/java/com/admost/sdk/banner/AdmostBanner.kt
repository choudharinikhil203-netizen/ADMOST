package com.admost.sdk.banner

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.util.AttributeSet
import android.view.Gravity
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import com.admost.sdk.Admost
import com.admost.sdk.model.AdFormat
import com.admost.sdk.model.AdResponse
import org.json.JSONObject

class AdmostBanner @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : FrameLayout(context, attrs, defStyleAttr) {

    private var currentAdResponse: AdResponse? = null
    private var listener: AdmostBannerListener? = null
    private var impressionRecorded = false

    fun loadAd(adUnitId: String, listener: AdmostBannerListener? = null) {
        this.listener = listener
        this.impressionRecorded = false
        removeAllViews()

        if (!Admost.isInitialized()) {
            listener?.onAdFailedToLoad("QORVYNTARA ADS SDK not initialized. Call Admost.initialize() first.")
            return
        }

        val requestJson = JSONObject().apply {
            put("adUnitId", adUnitId)
            put("appId", Admost.getAppId())
            put("sdkVersion", Admost.SDK_VERSION)
            put("format", AdFormat.BANNER.name)
            put("testMode", Admost.isTestMode())
            put("device", Admost.buildDeviceContextJson(context))
            put("consent", Admost.buildConsentJson())
        }

        Admost.httpClient.post(
            endpoint = "/api/v1/ad/request",
            body = requestJson,
            onSuccess = { resJson ->
                val response = AdResponse.fromJson(resJson.optJSONObject("data") ?: resJson)
                if (response.success && response.creative != null) {
                    currentAdResponse = response
                    renderBanner(response)
                } else {
                    listener?.onAdFailedToLoad(response.noFillReason ?: "NO_FILL")
                }
            },
            onError = { error -> listener?.onAdFailedToLoad(error) }
        )
    }

    private fun renderBanner(ad: AdResponse) {
        val creative = ad.creative ?: return
        if (!creative.mimeType.startsWith("image/")) {
            listener?.onAdFailedToLoad("Unsupported banner creative type: ${creative.mimeType}")
            return
        }

        setBackgroundColor(Color.parseColor("#1e293b"))
        val banner = FrameLayout(context).apply {
            layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
        }
        val imageView = ImageView(context).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            contentDescription = creative.title
            layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
        }
        banner.addView(imageView)

        val caption = TextView(context).apply {
            text = "${creative.title} | ${creative.callToAction}"
            setTextColor(Color.WHITE)
            textSize = 14f
            gravity = Gravity.CENTER_VERTICAL
            setPadding(12, 0, 12, 0)
            setBackgroundColor(Color.parseColor("#99000000"))
        }
        banner.addView(caption, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))

        if (ad.isTestAd) {
            val badge = TextView(context).apply {
                text = "QORVYNTARA TEST AD"
                textSize = 10f
                setTextColor(Color.YELLOW)
                setBackgroundColor(Color.parseColor("#80000000"))
            }
            banner.addView(badge, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.START))
        }

        banner.setOnClickListener {
            listener?.onAdClicked()
            Admost.httpClient.fireAndForget(ad.tracking.clickUrl)
            try {
                val browserIntent = Intent(Intent.ACTION_VIEW, Uri.parse(creative.landingUrl))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(browserIntent)
            } catch (_: Exception) { }
        }
        addView(banner)

        Admost.httpClient.getBitmap(creative.assetUrl, onSuccess = { bitmap ->
            imageView.setImageBitmap(bitmap)
            if (!impressionRecorded) {
                impressionRecorded = true
                Admost.httpClient.fireAndForget(ad.tracking.impressionUrl)
            }
            listener?.onAdLoaded()
        }, onError = { error ->
            removeAllViews()
            listener?.onAdFailedToLoad(error)
        })
    }
}
