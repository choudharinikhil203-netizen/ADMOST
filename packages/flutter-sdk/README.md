# QORVYNTARA ADS Flutter SDK

Add this local package to a Flutter application, then create one client instance:

```dart
final ads = QorvyntaraAds(const QorvyntaraAdsConfig(
  apiBaseUrl: 'https://api.example.com',
  appId: 'app_00001',
  apiKey: 'adm_pub_...',
  testMode: true,
));

final ad = await ads.loadAd(const QorvyntaraAdRequest(
  adUnitId: 'adu_00001',
  format: 'BANNER',
));
```

Render the returned creative in the Flutter app and send the impression tracking URL only once it is visible. Keep test mode enabled until the application and placement have been approved.
