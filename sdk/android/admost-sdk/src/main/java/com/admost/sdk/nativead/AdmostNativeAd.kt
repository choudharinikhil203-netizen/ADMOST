package com.admost.sdk.nativead

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import com.admost.sdk.Admost
import com.admost.sdk.model.AdResponse

class AdmostNativeAd internal constructor(
    private val context: Context,
    private val adResponse: AdResponse
) {
    val title: String = adResponse.creative?.title ?: ""
    val description: String? = adResponse.creative?.description
    val assetUrl: String = adResponse.creative?.assetUrl ?: ""
    val callToAction: String = adResponse.creative?.callToAction ?: "Learn More"
    val isTestAd: Boolean = adResponse.isTestAd

    fun registerViewForInteraction(containerView: View, vararg clickableViews: View) {
        // Record impression when registered
        Admost.httpClient.fireAndForget(adResponse.tracking.impressionUrl)

        val clickListener = View.OnClickListener {
            Admost.httpClient.fireAndForget(adResponse.tracking.clickUrl)
            try {
                adResponse.creative?.landingUrl?.let { url ->
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(intent)
                }
            } catch (_: Exception) {}
        }

        if (clickableViews.isNotEmpty()) {
            clickableViews.forEach { it.setOnClickListener(clickListener) }
        } else {
            containerView.setOnClickListener(clickListener)
        }
    }
}
