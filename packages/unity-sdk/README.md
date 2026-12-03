# QORVYNTARA ADS Unity SDK

Copy `Runtime/QorvyntaraAds.cs` into a Unity project or package it as a Unity Package Manager module. Create a client and call `LoadAd` from a `MonoBehaviour` coroutine.

```csharp
var client = new QorvyntaraAdsClient(new QorvyntaraAdsConfig {
    ApiBaseUrl = "https://api.example.com",
    AppId = "app_00001",
    ApiKey = "adm_pub_...",
    TestMode = Debug.isDebugBuild,
});

StartCoroutine(client.LoadAd(new AdRequest {
    AdUnitId = "adu_00001",
    Format = "REWARDED",
}, response => {
    // Render response.creative and call tracking only after the ad is shown.
}, error => Debug.LogWarning(error)));
```

The server decides eligibility and billing. A Unity project should keep production API keys out of public source control and use test mode during development.
