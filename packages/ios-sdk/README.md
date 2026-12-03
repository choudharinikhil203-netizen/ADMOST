# QORVYNTARA ADS iOS SDK

The Swift package requests server-selected ads and caches successful responses. The host app controls presentation and only fires the impression tracking URL after a creative becomes visible.

## Install

Add `packages/ios-sdk` as a local Swift package in Xcode, then configure one client instance:

```swift
let ads = QorvyntaraAds(configuration: .init(
    apiBaseURL: URL(string: "https://api.example.com")!,
    appID: "app_00001",
    apiKey: "adm_pub_...",
    testMode: true
))
```

## Request an ad

```swift
let response = try await ads.loadAd(.init(
    adUnitID: "adu_00001",
    format: "BANNER"
))
```

Set `testMode` to `false` only after the inventory and campaign are approved. The API remains the source of truth for tracking and billing.
