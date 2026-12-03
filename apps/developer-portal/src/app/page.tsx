'use client';

import React, { useState } from 'react';
import { Card, Button, Badge } from '@admost/shared-ui';

export default function DeveloperPortalPage() {
  const [selectedFormat, setSelectedFormat] = useState<'BANNER' | 'INTERSTITIAL' | 'REWARDED' | 'NATIVE'>('BANNER');

  const codeSnippets = {
    INITIALIZE: `// In your Android Application class or MainActivity
import com.admost.sdk.Admost
import com.admost.sdk.AdmostInitializationListener

class MyApplication : Application() {
    override fun onCreate() {
        super.onCreate()

        // Initialize ADMOST SDK
        Admost.initialize(
            context = this,
            appId = "YOUR_APP_ID", // Generated in Publisher Dashboard
            testMode = true,       // Set true for sideloaded/debug APKs
            listener = object : AdmostInitializationListener {
                override fun onInitializationSuccess() {
                    Log.d("ADMOST", "SDK initialized successfully")
                }

                override fun onInitializationFailed(error: String) {
                    Log.e("ADMOST", "Init failed: $error")
                }
            }
        )
    }
}`,
    BANNER: `// In your Activity or Fragment
import com.admost.sdk.banner.AdmostBanner
import com.admost.sdk.banner.AdmostBannerListener

val bannerView = AdmostBanner(this)
bannerContainer.addView(bannerView)

bannerView.loadAd(
    adUnitId = "YOUR_BANNER_AD_UNIT_ID",
    listener = object : AdmostBannerListener {
        override fun onAdLoaded() {
            Log.d("ADMOST", "Banner ad loaded and displayed")
        }

        override fun onAdFailedToLoad(error: String) {
            Log.e("ADMOST", "Banner failed: $error")
        }

        override fun onAdClicked() {
            Log.d("ADMOST", "Banner clicked")
        }
    }
)`,
    INTERSTITIAL: `// Load and show full-screen Interstitial ad
import com.admost.sdk.interstitial.AdmostInterstitial
import com.admost.sdk.interstitial.AdmostInterstitialListener

val interstitial = AdmostInterstitial(this, "YOUR_INTERSTITIAL_AD_UNIT_ID")

interstitial.setListener(object : AdmostInterstitialListener {
    override fun onAdLoaded() {
        // Show ad when ready (e.g. between game levels)
        interstitial.show()
    }

    override fun onAdDismissed() {
        Log.d("ADMOST", "Interstitial closed by user")
    }

    override fun onAdFailedToLoad(error: String) {
        Log.e("ADMOST", "Interstitial load failed: $error")
    }
})

interstitial.loadAd()`,
    REWARDED: `// Rewarded Video Ad with verified reward delivery
import com.admost.sdk.rewarded.AdmostRewarded
import com.admost.sdk.rewarded.AdmostRewardedListener
import com.admost.sdk.rewarded.AdmostReward

val rewardedAd = AdmostRewarded(this, "YOUR_REWARDED_AD_UNIT_ID")

rewardedAd.setListener(object : AdmostRewardedListener {
    override fun onAdLoaded() {
        rewardedAd.show()
    }

    override fun onUserEarnedReward(reward: AdmostReward) {
        // Cryptographically validated reward callback
        Log.d("ADMOST", "User earned \${reward.amount} \${reward.item}")
        grantUserCoins(reward.amount)
    }

    override fun onAdFailedToLoad(error: String) {
        Log.e("ADMOST", "Rewarded load error: $error")
    }
})

rewardedAd.loadAd()`,
    NATIVE: `// Custom Native Ad with seamless UI styling
import com.admost.sdk.nativead.AdmostNative
import com.admost.sdk.nativead.AdmostNativeAd

val nativeAdLoader = AdmostNative(this, "YOUR_NATIVE_AD_UNIT_ID")

nativeAdLoader.loadAd { nativeAd: AdmostNativeAd? ->
    if (nativeAd != null) {
        // Bind to your custom Android view
        headlineText.text = nativeAd.title
        bodyText.text = nativeAd.description
        ctaButton.text = nativeAd.callToAction
        adIconView.setImageURI(nativeAd.assetUrl)
        nativeAd.registerViewForInteraction(containerView, ctaButton)
    }
}`
  };

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#0f172a', color: '#f8fafc', padding: '32px 48px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '36px', borderBottom: '1px solid #334155', paddingBottom: '24px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <h1 style={{ fontSize: '28px', fontWeight: 800, color: '#38bdf8', margin: 0 }}>QORVYNTARA ADS</h1>
            <Badge variant="info">Developer Documentation & SDK</Badge>
          </div>
          <p style={{ fontSize: '14px', color: '#94a3b8', margin: '6px 0 0 0' }}>
            Official Kotlin Android SDK (package: <code>com.admost.sdk</code>) & REST Delivery APIs
          </p>
        </div>

        <div style={{ display: 'flex', gap: '12px' }}>
          <a href="/api-keys">
            <Button variant="outline" size="md">Manage API Keys</Button>
          </a>
          <a href="http://localhost:4000/api/docs" target="_blank" rel="noreferrer">
            <Button variant="primary" size="md">OpenAPI Explorer &rarr;</Button>
          </a>
        </div>
      </div>

      {/* Quick Setup Guide */}
      <div style={{ marginBottom: '32px' }}>
        <Card title="1. Add Gradle Dependency" subtitle="Include the QORVYNTARA ADS Android SDK library in your app build.gradle">
          <pre style={{ backgroundColor: '#090d16', padding: '16px', borderRadius: '6px', fontSize: '13px', color: '#e2e8f0', overflowX: 'auto', border: '1px solid #1e293b' }}>
{`dependencies {
    // ADMOST Global Advertising SDK (Kotlin Android Gradle Library)
    implementation("com.admost.sdk:admost-sdk:1.0.0")
}`}
          </pre>
        </Card>
      </div>

      <div style={{ marginBottom: '32px' }}>
        <Card title="2. Initialize SDK in Application" subtitle="Configure App ID and optional test mode">
          <pre style={{ backgroundColor: '#090d16', padding: '16px', borderRadius: '6px', fontSize: '13px', color: '#38bdf8', overflowX: 'auto', border: '1px solid #1e293b' }}>
{codeSnippets.INITIALIZE}
          </pre>
        </Card>
      </div>

      {/* Ad Format Selector */}
      <div style={{ marginBottom: '32px' }}>
        <Card title="3. Ad Format Implementation Examples" subtitle="Select format to view Kotlin code">
          <div style={{ display: 'flex', gap: '8px', marginBottom: '20px' }}>
            {(['BANNER', 'INTERSTITIAL', 'REWARDED', 'NATIVE'] as const).map(fmt => (
              <button
                key={fmt}
                onClick={() => setSelectedFormat(fmt)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '6px',
                  border: selectedFormat === fmt ? '1px solid #38bdf8' : '1px solid #334155',
                  backgroundColor: selectedFormat === fmt ? '#1e293b' : 'transparent',
                  color: selectedFormat === fmt ? '#38bdf8' : '#94a3b8',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                {fmt} ADS
              </button>
            ))}
          </div>

          <pre style={{ backgroundColor: '#090d16', padding: '16px', borderRadius: '6px', fontSize: '13px', color: '#a7f3d0', overflowX: 'auto', border: '1px solid #1e293b' }}>
{codeSnippets[selectedFormat]}
          </pre>
        </Card>
      </div>

      {/* Test Mode Note */}
      <div style={{ backgroundColor: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '8px', padding: '20px', display: 'flex', gap: '16px', alignItems: 'center' }}>
        <div style={{ fontSize: '32px' }}>🧪</div>
        <div>
          <div style={{ fontSize: '15px', fontWeight: 600, color: '#34d399' }}>
            Zero Play Store Publication Required for Testing
          </div>
          <div style={{ fontSize: '13px', color: '#94a3b8', marginTop: '4px' }}>
            After registering your app and placement, you can use <code>testMode = true</code> in debug builds. Test ads are marked as test inventory and do not change production earnings or balances.
          </div>
        </div>
      </div>
    </div>
  );
}
