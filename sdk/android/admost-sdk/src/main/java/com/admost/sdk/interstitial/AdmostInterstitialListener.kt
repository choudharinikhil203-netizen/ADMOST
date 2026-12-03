package com.admost.sdk.interstitial

interface AdmostInterstitialListener {
    fun onAdLoaded()
    fun onAdFailedToLoad(error: String)
    fun onAdDismissed()
    fun onAdClicked()
}
