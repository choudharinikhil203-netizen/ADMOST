import { AdserverService } from './adserver.service';
import { DatabaseService } from '../database/database.service';
import { Phase2Repository } from '../database/database.phase2';
import {
  AdFormat,
  PricingModel,
  CampaignStatus,
  CreativeStatus,
  AppStatus,
  AppPlatform,
  UserRole,
  TrackingEventType
} from '@admost/shared-types';
import { OwnershipVerificationMethod } from '@admost/shared-types';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

describe('AdserverService & Internal Auction Engine', () => {
  let adserver: AdserverService;
  let db: DatabaseService;
  const testDbFile = path.join(os.tmpdir(), `qorvyntara-${process.pid}-adserver.json`);
  const priorDatabaseFilePath = process.env.DATABASE_FILE_PATH;

  beforeEach(async () => {
    process.env.DATABASE_FILE_PATH = testDbFile;
    if (fs.existsSync(testDbFile)) {
      try { fs.unlinkSync(testDbFile); } catch {}
    }
    db = new DatabaseService();
    await db.onModuleInit();
    adserver = new AdserverService(db);
  });

  afterAll(() => {
    if (fs.existsSync(testDbFile)) {
      try { fs.unlinkSync(testDbFile); } catch {}
    }
    if (priorDatabaseFilePath === undefined) delete process.env.DATABASE_FILE_PATH;
    else process.env.DATABASE_FILE_PATH = priorDatabaseFilePath;
  });

  it('should deliver test creative for sideloaded APK in test mode', async () => {
    // 1. Create Publisher & App
    const pub = await db.createUser({
      email: 'pub@test.com',
      passwordHash: 'hash',
      fullName: 'Test Publisher',
      country: 'IN',
      role: UserRole.PUBLISHER,
      verificationStatus: 'VERIFIED' as any,
      mfaEnabled: false
    });

    const app = await db.createApp({
      publisherId: pub.id,
      name: 'Indie Game APK',
      bundleId: 'com.indie.game',
      platform: AppPlatform.ANDROID,
      isSideloaded: true
    });

    const adUnit = await db.createAdUnit({
      appId: app.id,
      publisherId: pub.id,
      name: 'Banner 320x50',
      format: AdFormat.BANNER,
      floorCpm: 0.20
    });

    // 2. Request ad with testMode = true
    const res = await adserver.processAdRequest({
      appId: app.id,
      adUnitId: adUnit.id,
      format: AdFormat.BANNER,
      testMode: true
    });

    expect(res.success).toBe(true);
    expect(res.isTestAd).toBe(true);
    expect(res.creative).toBeDefined();
    expect(res.creative?.title).toContain('QORVYNTARA TEST AD');
    expect(res.signedToken).toBeDefined();
    expect(res.tracking.impressionUrl).toContain('/api/v1/event/impression?token=');

    const forcedLiveRequest = await adserver.processAdRequest({
      appId: app.id,
      adUnitId: adUnit.id,
      format: AdFormat.BANNER,
      testMode: false
    });
    expect(forcedLiveRequest.success).toBe(true);
    expect(forcedLiveRequest.isTestAd).toBe(true);
  });

  it('rejects an app request when the API-key publisher does not own the app', async () => {
    const owner = await db.createUser({
      email: 'owner@test.com', passwordHash: 'hash', fullName: 'App Owner', country: 'IN',
      role: UserRole.PUBLISHER, verificationStatus: 'VERIFIED' as any, mfaEnabled: false,
    });
    const otherPublisher = await db.createUser({
      email: 'other@test.com', passwordHash: 'hash', fullName: 'Other Publisher', country: 'IN',
      role: UserRole.PUBLISHER, verificationStatus: 'VERIFIED' as any, mfaEnabled: false,
    });
    const app = await db.createApp({
      publisherId: owner.id, name: 'Owned App', bundleId: 'com.example.owned',
      platform: AppPlatform.ANDROID, isSideloaded: true,
    });
    const adUnit = await db.createAdUnit({
      appId: app.id, publisherId: owner.id, name: 'Owned banner', format: AdFormat.BANNER, floorCpm: 0.2,
    });

    const response = await adserver.processAdRequest({
      appId: app.id, adUnitId: adUnit.id, format: AdFormat.BANNER, testMode: true,
    }, undefined, otherPublisher.id);

    expect(response.success).toBe(false);
    expect(response.noFillReason).toBe('API_KEY_APP_OWNERSHIP_MISMATCH');
  });

  it('requires verified website ownership and a matching browser origin for web inventory', async () => {
    const publisher = await db.createUser({
      email: 'web-publisher@test.com',
      passwordHash: 'hash',
      fullName: 'Web Publisher',
      country: 'US',
      role: UserRole.PUBLISHER,
      verificationStatus: 'VERIFIED' as any,
      mfaEnabled: false,
    });
    const app = await db.createApp({
      publisherId: publisher.id,
      name: 'Example Site',
      bundleId: 'publisher.example',
      platform: AppPlatform.WEB,
      isSideloaded: false,
    });
    const repo = new Phase2Repository(db.getPhase2State());
    const website = await repo.createWebsite({
      publisherId: publisher.id,
      appId: app.id,
      domain: 'publisher.example',
      name: 'Example Site',
      ownershipVerificationMethod: OwnershipVerificationMethod.DNS_TXT,
    });
    const adUnit = await db.createAdUnit({
      appId: app.id,
      publisherId: publisher.id,
      name: 'Web Banner',
      format: AdFormat.BANNER,
      floorCpm: 0.2,
    });
    const webAdserver = new AdserverService(db, repo);

    const unverified = await webAdserver.processAdRequest({ appId: app.id, adUnitId: adUnit.id }, 'https://publisher.example');
    expect(unverified.noFillReason).toBe('WEB_ORIGIN_UNVERIFIED');

    await repo.updateWebsite(website.id, { challengeVerified: true, status: 'VERIFIED' });
    const wrongOrigin = await webAdserver.processAdRequest({ appId: app.id, adUnitId: adUnit.id }, 'https://attacker.example');
    expect(wrongOrigin.noFillReason).toBe('WEB_ORIGIN_MISMATCH');

    const matchingOrigin = await webAdserver.processAdRequest({ appId: app.id, adUnitId: adUnit.id }, 'https://publisher.example:8443');
    expect(matchingOrigin.success).toBe(true);
    expect(matchingOrigin.isTestAd).toBe(true);

    const nativeApp = await db.createApp({
      publisherId: publisher.id,
      name: 'Mobile App',
      bundleId: 'com.example.mobile',
      platform: AppPlatform.ANDROID,
      isSideloaded: true,
    });
    const nativeUnit = await db.createAdUnit({
      appId: nativeApp.id,
      publisherId: publisher.id,
      name: 'Mobile Banner',
      format: AdFormat.BANNER,
      floorCpm: 0.2,
    });
    const browserRequestForNativeUnit = await webAdserver.processAdRequest(
      { appId: nativeApp.id, adUnitId: nativeUnit.id },
      'https://attacker.example',
    );
    expect(browserRequestForNativeUnit.noFillReason).toBe('APP_ORIGIN_NOT_ALLOWED');
  });

  it('should run transparent auction and select highest eCPM candidate', async () => {
    // 1. Setup Publisher, App, Ad Unit (Approved)
    const pub = await db.createUser({
      email: 'livepub@test.com',
      passwordHash: 'hash',
      fullName: 'Live Pub',
      country: 'US',
      role: UserRole.PUBLISHER,
      verificationStatus: 'VERIFIED' as any,
      mfaEnabled: false
    });

    const app = await db.createApp({
      publisherId: pub.id,
      name: 'Top Android Game',
      bundleId: 'com.top.game',
      platform: AppPlatform.ANDROID,
      isSideloaded: false
    });
    await db.updateAppStatus(app.id, AppStatus.APPROVED);

    const adUnit = await db.createAdUnit({
      appId: app.id,
      publisherId: pub.id,
      name: 'Interstitial Placement',
      format: AdFormat.INTERSTITIAL,
      floorCpm: 1.00 // $1.00 Floor
    });

    // 2. Create Advertiser A: Bids $2.00 CPM
    const advA = await db.createUser({
      email: 'advA@test.com',
      passwordHash: 'hash',
      fullName: 'Adv A',
      country: 'US',
      role: UserRole.ADVERTISER,
      verificationStatus: 'VERIFIED' as any,
      mfaEnabled: false
    });

    const cmpA = await db.createCampaign({
      advertiserId: advA.id,
      name: 'Campaign A ($2.00 CPM)',
      format: AdFormat.INTERSTITIAL,
      pricingModel: PricingModel.CPM,
      bidAmount: 2.00,
      dailyBudget: 100,
      totalBudget: 500,
      pacing: 'EVEN',
      targeting: { countries: ['US'] },
      startDate: new Date().toISOString(),
      creative: {
        id: 'crt_A',
        campaignId: '',
        title: 'Ad A - Highest Bid',
        assetUrl: 'https://cdn.example.com/ad_a.png',
        callToAction: 'Install',
        landingUrl: 'https://example.com/app_a',
        mimeType: 'image/png',
        status: CreativeStatus.APPROVED,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    });
    await db.updateCampaign(cmpA.id, { status: CampaignStatus.ACTIVE });

    // 3. Create Advertiser B: Bids $1.20 CPM
    const cmpB = await db.createCampaign({
      advertiserId: advA.id,
      name: 'Campaign B ($1.20 CPM)',
      format: AdFormat.INTERSTITIAL,
      pricingModel: PricingModel.CPM,
      bidAmount: 1.20,
      dailyBudget: 100,
      totalBudget: 500,
      pacing: 'EVEN',
      targeting: { countries: ['US'] },
      startDate: new Date().toISOString(),
      creative: {
        id: 'crt_B',
        campaignId: '',
        title: 'Ad B - Lower Bid',
        assetUrl: 'https://cdn.example.com/ad_b.png',
        callToAction: 'Play',
        landingUrl: 'https://example.com/app_b',
        mimeType: 'image/png',
        status: CreativeStatus.APPROVED,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    });
    await db.updateCampaign(cmpB.id, { status: CampaignStatus.ACTIVE });

    // 4. Run Live Auction Request
    const res = await adserver.processAdRequest({
      appId: app.id,
      adUnitId: adUnit.id,
      format: AdFormat.INTERSTITIAL,
      device: { country: 'US', deviceType: 'MOBILE' },
      testMode: false
    });

    expect(res.success).toBe(true);
    expect(res.creative?.title).toBe('Ad A - Highest Bid');
    expect(res.isTestAd).toBe(false);

    // Verify token validity
    const tokenPayload = adserver.verifyTrackingToken(res.signedToken);
    expect(tokenPayload.campaignId).toBe(cmpA.id);
    expect(tokenPayload.clearingPrice).toBe(1.21); // Second price ($1.20 + $0.01)
  });

  it('enforces campaign frequency caps per server-hashed request IP', async () => {
    const publisher = await db.createUser({
      email: 'cap-publisher@test.com', passwordHash: 'hash', fullName: 'Cap Publisher', country: 'US',
      role: UserRole.PUBLISHER, verificationStatus: 'VERIFIED' as any, mfaEnabled: false
    });
    const app = await db.createApp({
      publisherId: publisher.id, name: 'Cap Test App', bundleId: 'com.cap.test',
      platform: AppPlatform.ANDROID, isSideloaded: false
    });
    await db.updateAppStatus(app.id, AppStatus.APPROVED);
    const adUnit = await db.createAdUnit({
      appId: app.id, publisherId: publisher.id, name: 'Cap Banner', format: AdFormat.BANNER, floorCpm: 0.1
    });
    const advertiser = await db.createUser({
      email: 'cap-advertiser@test.com', passwordHash: 'hash', fullName: 'Cap Advertiser', country: 'US',
      role: UserRole.ADVERTISER, verificationStatus: 'VERIFIED' as any, mfaEnabled: false
    });
    const campaign = await db.createCampaign({
      advertiserId: advertiser.id, name: 'Capped campaign', format: AdFormat.BANNER,
      pricingModel: PricingModel.CPM, bidAmount: 2, dailyBudget: 100, totalBudget: 500,
      pacing: 'EVEN', targeting: {}, frequencyCap: { impressions: 1, windowSeconds: 3600 },
      startDate: new Date().toISOString(),
      creative: {
        id: 'cap-creative', campaignId: '', title: 'Cap Creative', assetUrl: 'https://cdn.example.com/cap.png',
        callToAction: 'View', landingUrl: 'https://example.com', mimeType: 'image/png',
        status: CreativeStatus.APPROVED, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
      }
    });
    await db.updateCampaign(campaign.id, { status: CampaignStatus.ACTIVE });

    const firstRequest = { appId: app.id, adUnitId: adUnit.id, device: { ip: '203.0.113.10' } };
    const firstAd = await adserver.processAdRequest(firstRequest);
    expect(firstAd.success).toBe(true);
    const payload = adserver.verifyTrackingToken(firstAd.signedToken);
    await db.recordAdEvent({
      adId: payload.adId,
      eventType: TrackingEventType.AD_IMPRESSION,
      appId: payload.appId,
      adUnitId: payload.adUnitId,
      campaignId: payload.campaignId,
      creativeId: payload.creativeId,
      publisherId: payload.publisherId,
      advertiserId: payload.advertiserId,
      ipHash: payload.ipHash,
      country: payload.country,
      clearingPrice: 0.002,
      publisherShare: 0.0014,
      platformFee: 0.0006,
      isValid: true,
      isTestMode: false,
      fraudScore: 0,
      nonce: payload.nonce
    });

    const repeatViewer = await adserver.processAdRequest(firstRequest);
    expect(repeatViewer.success).toBe(false);
    expect(repeatViewer.noFillReason).toBe('NO_ELIGIBLE_CAMPAIGN');

    const anotherViewer = await adserver.processAdRequest({
      ...firstRequest, device: { ip: '198.51.100.20' }
    });
    expect(anotherViewer.success).toBe(true);
  });

  it('should return clean no-fill when bid is below floor CPM', async () => {
    const pub = await db.createUser({
      email: 'floorpub@test.com',
      passwordHash: 'hash',
      fullName: 'Floor Pub',
      country: 'IN',
      role: UserRole.PUBLISHER,
      verificationStatus: 'VERIFIED' as any,
      mfaEnabled: false
    });

    const app = await db.createApp({
      publisherId: pub.id,
      name: 'High End App',
      bundleId: 'com.highend.app',
      platform: AppPlatform.ANDROID,
      isSideloaded: false
    });
    await db.updateAppStatus(app.id, AppStatus.APPROVED);

    const adUnit = await db.createAdUnit({
      appId: app.id,
      publisherId: pub.id,
      name: 'High Floor Banner',
      format: AdFormat.BANNER,
      floorCpm: 5.00 // $5.00 Floor CPM
    });

    // Cheap campaign bidding $1.00 (below $5.00 floor)
    const cmp = await db.createCampaign({
      advertiserId: pub.id,
      name: 'Cheap Ad ($1.00 CPM)',
      format: AdFormat.BANNER,
      pricingModel: PricingModel.CPM,
      bidAmount: 1.00,
      dailyBudget: 50,
      totalBudget: 100,
      pacing: 'EVEN',
      targeting: {},
      startDate: new Date().toISOString(),
      creative: {
        id: 'crt_cheap',
        campaignId: '',
        title: 'Cheap',
        assetUrl: 'https://cdn.example.com/cheap.png',
        callToAction: 'View',
        landingUrl: 'https://cheap.com',
        mimeType: 'image/png',
        status: CreativeStatus.APPROVED,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    });
    await db.updateCampaign(cmp.id, { status: CampaignStatus.ACTIVE });

    // Request ad with testMode = false
    const res = await adserver.processAdRequest({
      appId: app.id,
      adUnitId: adUnit.id,
      format: AdFormat.BANNER,
      testMode: false
    });

    expect(res.success).toBe(false);
    expect(res.noFillReason).toBe('NO_ELIGIBLE_CAMPAIGN');
  });
});
