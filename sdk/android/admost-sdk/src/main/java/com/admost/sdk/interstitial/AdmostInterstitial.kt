package com.admost.sdk.interstitial

import android.app.Dialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.view.Gravity
import android.view.ViewGroup
import android.view.Window
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import com.admost.sdk.Admost
import com.admost.sdk.model.AdFormat
import com.admost.sdk.model.AdResponse
import org.json.JSONObject

class AdmostInterstitial(
    private val context: Context,
    private val adUnitId: String
) {
    private var adResponse: AdResponse? = null
    private var listener: AdmostInterstitialListener? = null
    private var isLoaded = false

    fun setListener(listener: AdmostInterstitialListener) {
        this.listener = listener
    }

    fun isLoaded(): Boolean = isLoaded && adResponse != null

    fun loadAd() {
        if (!Admost.isInitialized()) {
            listener?.onAdFailedToLoad("QORVYNTARA ADS SDK not initialized")
            return
        }

        val requestJson = JSONObject().apply {
            put("adUnitId", adUnitId)
            put("appId", Admost.getAppId())
            put("sdkVersion", Admost.SDK_VERSION)
            put("format", AdFormat.INTERSTITIAL.name)
            put("testMode", Admost.isTestMode())
            put("device", Admost.buildDeviceContextJson(context))
            put("consent", Admost.buildConsentJson())
        }

        Admost.httpClient.post(
            endpoint = "/api/v1/ad/request",
            body = requestJson,
            onSuccess = { resJson ->
                val response = AdResponse.fromJson(resJson.optJSONObject("data") ?: resJson)
                val creative = response.creative
                if (response.success && creative != null && creative.mimeType.startsWith("image/")) {
                    adResponse = response
                    isLoaded = true
                    listener?.onAdLoaded()
                } else {
                    listener?.onAdFailedToLoad(response.noFillReason ?: "Unsupported interstitial creative type")
                }
            },
            onError = { error -> listener?.onAdFailedToLoad(error) }
        )
    }

    fun show() {
        val ad = adResponse
        val creative = ad?.creative
        if (ad == null || creative == null || !isLoaded) {
            listener?.onAdFailedToLoad("Interstitial ad not ready to show")
            return
        }

        Admost.httpClient.getBitmap(creative.assetUrl, onSuccess = { bitmap ->
            val dialog = Dialog(context)
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
            val root = FrameLayout(context).apply { setBackgroundColor(Color.BLACK) }
            val image = ImageView(context).apply {
                setImageBitmap(bitmap)
                scaleType = ImageView.ScaleType.FIT_CENTER
                contentDescription = creative.title
                layoutParams = FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            }
            root.addView(image)

            val title = TextView(context).apply {
                text = creative.title
                setTextColor(Color.WHITE)
                textSize = 20f
                gravity = Gravity.CENTER
                setPadding(20, 14, 20, 14)
                setBackgroundColor(Color.parseColor("#99000000"))
            }
            root.addView(title, FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP
            ))

            if (ad.isTestAd) {
                val badge = TextView(context).apply {
                    text = "QORVYNTARA TEST AD"
                    setTextColor(Color.YELLOW)
                    setBackgroundColor(Color.parseColor("#99000000"))
                    textSize = 11f
                    setPadding(8, 4, 8, 4)
                }
                root.addView(badge, FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.TOP or Gravity.START
                ))
            }

            val close = Button(context).apply {
                text = "Close"
                setOnClickListener {
                    dialog.dismiss()
                    listener?.onAdDismissed()
                }
            }
            root.addView(close, FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.END
            ))

            val callToAction = Button(context).apply {
                text = creative.callToAction
                setBackgroundColor(Color.parseColor("#2563eb"))
                setTextColor(Color.WHITE)
                setOnClickListener {
                    listener?.onAdClicked()
                    Admost.httpClient.fireAndForget(ad.tracking.clickUrl)
                    try {
                        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(creative.landingUrl))
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        context.startActivity(intent)
                    } catch (_: Exception) { }
                    dialog.dismiss()
                }
            }
            val ctaParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
            ).apply { setMargins(32, 24, 32, 40) }
            root.addView(callToAction, ctaParams)

            dialog.setContentView(root)
            dialog.window?.setBackgroundDrawable(ColorDrawable(Color.BLACK))
            dialog.show()
            dialog.window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            Admost.httpClient.fireAndForget(ad.tracking.impressionUrl)
            isLoaded = false
        }, onError = { error ->
            isLoaded = false
            listener?.onAdFailedToLoad(error)
        })
    }
}
