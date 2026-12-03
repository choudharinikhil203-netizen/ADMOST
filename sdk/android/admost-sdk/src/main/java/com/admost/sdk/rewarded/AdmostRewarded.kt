package com.admost.sdk.rewarded

import android.app.Dialog
import android.content.Context
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.media.MediaPlayer
import android.net.Uri
import android.view.ViewGroup
import android.view.Window
import android.widget.Button
import android.widget.FrameLayout
import android.widget.VideoView
import com.admost.sdk.Admost
import com.admost.sdk.model.AdResponse
import org.json.JSONObject

class AdmostRewarded(
    private val context: Context,
    private val adUnitId: String
) {
    private var adResponse: AdResponse? = null
    private var listener: AdmostRewardedListener? = null
    private var isLoaded = false

    fun setListener(listener: AdmostRewardedListener) {
        this.listener = listener
    }

    fun isLoaded(): Boolean = isLoaded && adResponse != null

    fun loadAd() {
        if (!Admost.isInitialized()) {
            listener?.onAdFailedToLoad("QORVYNTARA ADS SDK not initialized")
            return
        }

        val requestJson = JSONObject()
        requestJson.put("adUnitId", adUnitId)
        requestJson.put("appId", Admost.getAppId())
        requestJson.put("sdkVersion", Admost.SDK_VERSION)
        requestJson.put("format", com.admost.sdk.model.AdFormat.REWARDED.name)
        requestJson.put("testMode", Admost.isTestMode())
        requestJson.put("device", Admost.buildDeviceContextJson(context))
        requestJson.put("consent", Admost.buildConsentJson())

        Admost.httpClient.post(
            endpoint = "/api/v1/ad/request",
            body = requestJson,
            onSuccess = { resJson ->
                val response = AdResponse.fromJson(resJson.optJSONObject("data") ?: resJson)
                if (response.success && response.creative != null) {
                    this.adResponse = response
                    this.isLoaded = true
                    listener?.onAdLoaded()
                } else {
                    listener?.onAdFailedToLoad(response.noFillReason ?: "NO_FILL")
                }
            },
            onError = { err -> listener?.onAdFailedToLoad(err) }
        )
    }

    fun show() {
        val ad = adResponse
        val creative = ad?.creative
        if (ad == null || creative == null || !isLoaded) {
            listener?.onAdFailedToLoad("Rewarded video ad not ready to show")
            return
        }
        if (!creative.mimeType.startsWith("video/")) {
            listener?.onAdFailedToLoad("Rewarded creative is not a video")
            return
        }

        val dialog = Dialog(context)
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
        val root = FrameLayout(context)
        root.setBackgroundColor(Color.BLACK)
        val videoView = VideoView(context)
        videoView.layoutParams = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        )
        root.addView(videoView)
        dialog.setContentView(root)
        dialog.window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        dialog.window?.setBackgroundDrawable(ColorDrawable(Color.BLACK))
        dialog.setCancelable(true)
        dialog.show()
        this.isLoaded = false

        var videoPrepared = false
        var playbackAuthorized = false
        fun startPlaybackWhenReady() {
            if (videoPrepared && playbackAuthorized && !videoView.isPlaying) videoView.start()
        }

        fun failPlayback(reason: String) {
            if (dialog.isShowing) dialog.dismiss()
            listener?.onAdFailedToLoad(reason)
        }

        videoView.setOnPreparedListener { player: MediaPlayer ->
            player.isLooping = false
            videoPrepared = true
            startPlaybackWhenReady()
        }
        videoView.setOnErrorListener { _, what, extra ->
            failPlayback("Rewarded video playback failed ($what/$extra)")
            true
        }
        videoView.setOnCompletionListener {
            val completionUrl = ad.tracking.videoCompleteUrl ?: ad.tracking.rewardUrl
            if (completionUrl.isNullOrBlank()) {
                failPlayback("Reward verification endpoint is unavailable")
            } else {
                Admost.httpClient.get(completionUrl, onSuccess = { responseText ->
                    val envelope = try { JSONObject(responseText) } catch (_: Exception) { JSONObject() }
                    val result = envelope.optJSONObject("data") ?: envelope
                    if (result.optBoolean("success") && result.optBoolean("rewardVerified")) {
                        listener?.onUserEarnedReward(AdmostReward(ad.rewardAmount, ad.rewardItem))
                        val closeButton = Button(context).apply {
                            text = "Close"
                            setTextColor(Color.WHITE)
                            setBackgroundColor(Color.rgb(16, 185, 129))
                            setOnClickListener { dialog.dismiss() }
                        }
                        val buttonParams = FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT
                        ).apply { gravity = android.view.Gravity.BOTTOM; setMargins(32, 24, 32, 40) }
                        root.addView(closeButton, buttonParams)
                    } else {
                        failPlayback(envelope.optString("message", "Reward could not be verified"))
                    }
                }, onError = { reason -> failPlayback(reason) })
            }
        }
        videoView.setVideoURI(Uri.parse(creative.assetUrl))

        Admost.httpClient.get(ad.tracking.impressionUrl, onSuccess = {
            val startUrl = ad.tracking.videoStartUrl
            if (startUrl.isNullOrBlank()) {
                failPlayback("Video start tracking endpoint is unavailable")
            } else {
                Admost.httpClient.get(startUrl, onSuccess = {
                    playbackAuthorized = true
                    startPlaybackWhenReady()
                }, onError = { reason -> failPlayback(reason) })
            }
        }, onError = { reason -> failPlayback(reason) })
    }
}
