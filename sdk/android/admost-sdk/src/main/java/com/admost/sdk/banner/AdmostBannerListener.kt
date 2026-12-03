package com.admost.sdk.banner

interface AdmostBannerListener {
    fun onAdLoaded()
    fun onAdFailedToLoad(error: String)
    fun onAdClicked()
}
