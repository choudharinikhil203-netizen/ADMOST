package com.admost.sdk.rewarded

interface AdmostRewardedListener {
    fun onAdLoaded()
    fun onAdFailedToLoad(error: String)
    fun onUserEarnedReward(reward: AdmostReward)
}
