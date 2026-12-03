# QORVYNTARA ADS Android SDK

This Android library requests banner, interstitial, native, and rewarded ad responses from the QORVYNTARA API. It intentionally reports no revenue locally: billing is decided by the server's validated tracking events.

## Install

Add the library module to the host application's Gradle settings, then initialize it once:

```kotlin
QorvyntaraAds.initialize(applicationContext, QorvyntaraAdsConfig(
    apiBaseUrl = "https://api.example.com",
    appId = "app_00001",
    apiKey = "adm_pub_...",
    testMode = BuildConfig.DEBUG,
))
```

## Request and cache an ad

```kotlin
QorvyntaraAds.getInstance().loadAd(AdRequest(
    adUnitId = "adu_00001",
    format = "BANNER",
)) { result ->
    result.onSuccess { response ->
        // Render response.creative in the host app and fire response.impressionUrl only after display.
    }
}
```

Use only approved production inventory with `testMode = false`. The SDK requires only `INTERNET` and `ACCESS_NETWORK_STATE` permissions.
