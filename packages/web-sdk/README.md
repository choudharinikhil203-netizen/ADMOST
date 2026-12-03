# QORVYNTARA ADS browser SDK

This package renders ads on verified publisher websites. The website must be
registered in the publisher dashboard, DNS TXT verified, and approved for
delivery. Create an ad unit matching each format you plan to use: `BANNER`,
`REWARDED`, `INTERSTITIAL`, or `NATIVE`.

```ts
import { QorvyntaraAds } from '@qorvyntara-ads/web-sdk';

const ads = new QorvyntaraAds({
  apiBaseUrl: 'https://api.example.com',
  appId: 'app_00001',
  apiKey: 'adm_pub_...',
  testMode: true,
});

const result = await ads.loadBanner('#ad-slot', 'adu_00001');
if (!result.success) console.info('No ad:', result.noFillReason);

await ads.loadRewardedVideo('#reward-slot', 'adu_00002', reward => {
  // Grant the in-site reward only after server verification.
  console.info(`Verified reward: ${reward.amount} ${reward.item}`);
});

await ads.showInterstitial('adu_00003');

await ads.loadNative('#native-slot', 'adu_00004');
```

Use the linked WEB app ID, publisher API key, and matching ad unit IDs shown in the publisher
dashboard. Keep `testMode` enabled while validating placements. The API checks
the browser `Origin` against the website's verified domain before returning an
ad. Rewarded units use server-recorded impressions and video starts, and the
reward callback runs only after the server verifies completion. Production
sites and the API must use HTTPS. Image interstitials open in an accessible
full-screen overlay and resolve when the user closes it. Native placements
render title, description, image, and CTA as a card.

Build with `npm run build --workspace=packages/web-sdk`.
