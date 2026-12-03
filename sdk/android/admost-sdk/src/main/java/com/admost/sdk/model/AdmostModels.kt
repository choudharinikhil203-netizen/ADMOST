package com.admost.sdk.model

import org.json.JSONObject

enum class AdFormat {
    BANNER,
    INTERSTITIAL,
    REWARDED,
    NATIVE
}

data class Creative(
    val id: String,
    val title: String,
    val description: String?,
    val assetUrl: String,
    val companionUrl: String?,
    val videoDuration: Int?,
    val callToAction: String,
    val landingUrl: String,
    val width: Int?,
    val height: Int?,
    val mimeType: String
) {
    companion object {
        fun fromJson(json: JSONObject): Creative {
            return Creative(
                id = json.optString("id", ""),
                title = json.optString("title", "Ad"),
                description = json.optString("description", null),
                assetUrl = json.optString("assetUrl", ""),
                companionUrl = json.optString("companionUrl", null),
                videoDuration = if (json.has("videoDuration")) json.getInt("videoDuration") else null,
                callToAction = json.optString("callToAction", "Learn More"),
                landingUrl = json.optString("landingUrl", ""),
                width = if (json.has("width")) json.getInt("width") else null,
                height = if (json.has("height")) json.getInt("height") else null,
                mimeType = json.optString("mimeType", "image/png")
            )
        }
    }
}

data class TrackingUrls(
    val impressionUrl: String,
    val clickUrl: String,
    val rewardUrl: String?,
    val videoStartUrl: String?,
    val videoCompleteUrl: String?
) {
    companion object {
        fun fromJson(json: JSONObject): TrackingUrls {
            return TrackingUrls(
                impressionUrl = json.optString("impressionUrl", ""),
                clickUrl = json.optString("clickUrl", ""),
                rewardUrl = json.optString("rewardUrl", null),
                videoStartUrl = json.optString("videoStartUrl", null),
                videoCompleteUrl = json.optString("videoCompleteUrl", null)
            )
        }
    }
}

data class AdResponse(
    val success: Boolean,
    val adId: String?,
    val adUnitId: String,
    val format: AdFormat,
    val creative: Creative?,
    val tracking: TrackingUrls,
    val signedToken: String,
    val isTestAd: Boolean,
    val noFillReason: String?,
    val rewardAmount: Int,
    val rewardItem: String
) {
    companion object {
        fun fromJson(json: JSONObject): AdResponse {
            val success = json.optBoolean("success", false)
            val formatStr = json.optString("format", "BANNER")
            val format = try { AdFormat.valueOf(formatStr) } catch (_: Exception) { AdFormat.BANNER }

            val creative = if (json.has("creative") && !json.isNull("creative")) {
                Creative.fromJson(json.getJSONObject("creative"))
            } else null

            val tracking = if (json.has("tracking") && !json.isNull("tracking")) {
                TrackingUrls.fromJson(json.getJSONObject("tracking"))
            } else TrackingUrls("", "", null, null, null)
            val reward = json.optJSONObject("reward")

            return AdResponse(
                success = success,
                adId = json.optString("adId", null),
                adUnitId = json.optString("adUnitId", ""),
                format = format,
                creative = creative,
                tracking = tracking,
                signedToken = json.optString("signedToken", ""),
                isTestAd = json.optBoolean("isTestAd", false),
                noFillReason = json.optString("noFillReason", null),
                rewardAmount = reward?.optInt("amount", 1) ?: 1,
                rewardItem = reward?.optString("item", "Reward") ?: "Reward"
            )
        }
    }
}
