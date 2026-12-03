package com.admost.demo

import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.admost.sdk.Admost
import com.admost.sdk.AdmostInitializationListener
import com.admost.sdk.banner.AdmostBanner
import com.admost.sdk.banner.AdmostBannerListener
import com.admost.sdk.interstitial.AdmostInterstitial
import com.admost.sdk.interstitial.AdmostInterstitialListener
import com.admost.sdk.nativead.AdmostNative
import com.admost.sdk.rewarded.AdmostReward
import com.admost.sdk.rewarded.AdmostRewarded
import com.admost.sdk.rewarded.AdmostRewardedListener

class MainActivity : AppCompatActivity() {

    private lateinit var statusText: TextView
    private lateinit var consoleLog: TextView
    private lateinit var bannerContainer: FrameLayout
    private lateinit var nativeAdContainer: FrameLayout

    private var interstitialAd: AdmostInterstitial? = null
    private var rewardedAd: AdmostRewarded? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        statusText = findViewById(R.id.statusText)
        consoleLog = findViewById(R.id.consoleLog)
        bannerContainer = findViewById(R.id.bannerContainer)
        nativeAdContainer = findViewById(R.id.nativeAdContainer)

        log("Initializing ADMOST SDK with testMode = true...")

        // Initialize SDK
        Admost.initialize(
            context = this,
            appId = "demo_app_sideloaded_id",
            testMode = true,
            listener = object : AdmostInitializationListener {
                override fun onInitializationSuccess() {
                    statusText.text = "ADMOST SDK 1.0.0 Ready • Test Mode Active"
                    statusText.setTextColor(Color.parseColor("#34d399"))
                    log("[Success] SDK initialized successfully.")
                }

                override fun onInitializationFailed(error: String) {
                    statusText.text = "Init Failed: $error"
                    statusText.setTextColor(Color.parseColor("#f87171"))
                    log("[Error] Initialization failed: $error")
                }
            }
        )

        setupButtons()
    }

    private fun setupButtons() {
        // Banner Button
        findViewById<Button>(R.id.btnLoadBanner).setOnClickListener {
            log("[Action] Loading 320x50 Banner ad...")
            bannerContainer.removeAllViews()
            val banner = AdmostBanner(this)
            bannerContainer.addView(banner)

            banner.loadAd(
                adUnitId = "banner_test_unit",
                listener = object : AdmostBannerListener {
                    override fun onAdLoaded() {
                        log("[Banner] Ad loaded and impression recorded.")
                    }

                    override fun onAdFailedToLoad(error: String) {
                        log("[Banner Error] Load failed: $error")
                    }

                    override fun onAdClicked() {
                        log("[Banner] Click detected! Opening landing destination.")
                    }
                }
            )
        }

        // Interstitial Button
        findViewById<Button>(R.id.btnShowInterstitial).setOnClickListener {
            log("[Action] Requesting Interstitial ad...")
            interstitialAd = AdmostInterstitial(this, "interstitial_test_unit").apply {
                setListener(object : AdmostInterstitialListener {
                    override fun onAdLoaded() {
                        log("[Interstitial] Ad loaded ready. Showing full-screen dialog...")
                        show()
                    }

                    override fun onAdFailedToLoad(error: String) {
                        log("[Interstitial Error] Load failed: $error")
                    }

                    override fun onAdDismissed() {
                        log("[Interstitial] Ad closed by user.")
                    }

                    override fun onAdClicked() {
                        log("[Interstitial] Click registered.")
                    }
                })
                loadAd()
            }
        }

        // Rewarded Video Button
        findViewById<Button>(R.id.btnShowRewarded).setOnClickListener {
            log("[Action] Loading Rewarded Video ad...")
            rewardedAd = AdmostRewarded(this, "rewarded_test_unit").apply {
                setListener(object : AdmostRewardedListener {
                    override fun onAdLoaded() {
                        log("[Rewarded] Video ready. Presenting playback...")
                        show()
                    }

                    override fun onAdFailedToLoad(error: String) {
                        log("[Rewarded Error] Load failed: $error")
                    }

                    override fun onUserEarnedReward(reward: AdmostReward) {
                        log("[Reward Verified! 🎉] User granted ${reward.amount} ${reward.item} via cryptographically validated callback.")
                    }
                })
                loadAd()
            }
        }

        // Native Ad Button
        findViewById<Button>(R.id.btnLoadNative).setOnClickListener {
            log("[Action] Loading Native Ad...")
            val nativeLoader = AdmostNative(this, "native_test_unit")
            nativeLoader.loadAd { nativeAd ->
                if (nativeAd != null) {
                    nativeAdContainer.removeAllViews()
                    nativeAdContainer.visibility = View.VISIBLE

                    val tv = TextView(this)
                    tv.text = "🎯 NATIVE AD\nHeadline: ${nativeAd.title}\n${nativeAd.description ?: ""}\nCTA: [${nativeAd.callToAction}]"
                    tv.setTextColor(Color.WHITE)
                    tv.textSize = 13f

                    nativeAdContainer.addView(tv)
                    nativeAd.registerViewForInteraction(nativeAdContainer)
                    log("[Native Ad] Rendered and bound to host layout.")
                } else {
                    log("[Native Ad Error] No fill or load failed.")
                }
            }
        }
    }

    private fun log(message: String) {
        val current = consoleLog.text.toString()
        consoleLog.text = "$current$message\n"
    }
}
