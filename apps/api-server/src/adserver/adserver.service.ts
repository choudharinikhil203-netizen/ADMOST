import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Optional,
  Logger
} from '@nestjs/common';
import { DatabaseService, CampaignRecord, AppRecord, AdUnitRecord } from '../database/database.service';
import { Phase2Repository } from '../database/database.phase2';
import {
  AdFormat,
  PricingModel,
  CampaignStatus,
  CreativeStatus,
  AppStatus,
  AdResponsePayload,
  SignedTrackingPayload,
  TrackingEventType
} from '@admost/shared-types';
import { AdRequestDto } from './dto/ad-request.dto';
import { CryptoUtil } from '../common/utils/crypto.util';
import { loadConfiguration, AppConfig } from '../config/configuration';
import { v4 as uuidv4 } from 'uuid';
import { RateLimitService } from '../security/rate-limit.service';
import { MediationService } from '../mediation/mediation.service';
import { MetricsService } from '../health/metrics.service';

@Injectable()
export class AdserverService {
  private readonly logger = new Logger(AdserverService.name);
  private config: AppConfig;

  constructor(
    private db: DatabaseService,
    @Optional() private readonly phase2?: Phase2Repository,
    @Optional() private readonly rateLimit?: RateLimitService,
    @Optional() private readonly mediation?: MediationService,
    @Optional() private readonly metrics?: MetricsService,
  ) {
    this.config = loadConfiguration();
  }

  /**
   * Generates a cryptographically signed tracking token (HMAC-SHA256)
   */
  generateSignedToken(payload: SignedTrackingPayload): string {
    const rawPayload = JSON.stringify(payload);
    const base64Payload = Buffer.from(rawPayload, 'utf8').toString('base64url');
    const signature = CryptoUtil.hmacSha256(base64Payload, this.config.eventTokenSecret);
    return `${base64Payload}.${signature}`;
  }

  /**
   * Verifies and decodes a signed tracking token
   */
  verifyTrackingToken(token: string): SignedTrackingPayload {
    const parts = token.split('.');
    if (parts.length !== 2) {
      throw new BadRequestException('Malformed signed tracking token');
    }
    const [base64Payload, signature] = parts;
    const isValid = CryptoUtil.verifyHmac(base64Payload, signature, this.config.eventTokenSecret);
    if (!isValid) {
      throw new BadRequestException('Invalid cryptographic token signature');
    }

    try {
      const jsonStr = Buffer.from(base64Payload, 'base64url').toString('utf8');
      const payload: SignedTrackingPayload = JSON.parse(jsonStr);

      // Verify expiration (15-minute token window)
      if (Date.now() > payload.expiresAt) {
        throw new BadRequestException('Tracking token has expired');
      }

      return payload;
    } catch {
      throw new BadRequestException('Invalid token encoding');
    }
  }

  /**
   * Core Ad Request Delivery Engine
   */
  async processAdRequest(dto: AdRequestDto, requestOrigin?: string, requestingPublisherId?: string): Promise<AdResponsePayload> {
    const now = Date.now();
    const adId = uuidv4();

    // 1. Authenticate App & Ad Unit
    const app = await this.db.findAppById(dto.appId);
    if (!app) {
      return {
        success: false,
        adUnitId: dto.adUnitId,
        format: dto.format || AdFormat.BANNER,
        tracking: { impressionUrl: '', clickUrl: '' },
        signedToken: '',
        isTestAd: false,
        expiresAt: new Date(now + 900000).toISOString(),
        noFillReason: 'APP_NOT_FOUND'
      };
    }

    if (requestingPublisherId && app.publisherId !== requestingPublisherId) {
      return {
        success: false,
        adUnitId: dto.adUnitId,
        format: dto.format || AdFormat.BANNER,
        tracking: { impressionUrl: '', clickUrl: '' },
        signedToken: '',
        isTestAd: false,
        expiresAt: new Date(now + 900000).toISOString(),
        noFillReason: 'API_KEY_APP_OWNERSHIP_MISMATCH',
      };
    }

    if (app.platform !== 'WEB' && requestOrigin) {
      return {
        success: false,
        adUnitId: dto.adUnitId,
        format: dto.format || AdFormat.BANNER,
        tracking: { impressionUrl: '', clickUrl: '' },
        signedToken: '',
        isTestAd: false,
        expiresAt: new Date(now + 900000).toISOString(),
        noFillReason: 'APP_ORIGIN_NOT_ALLOWED'
      };
    }

    if (app.platform === 'WEB') {
      const website = await this.phase2?.findWebsiteByAppId(app.id);
      let originHost = '';
      try {
        originHost = new URL(requestOrigin || '').hostname.toLowerCase();
      } catch {
        // Missing or invalid Origin is not accepted for browser inventory.
      }
      if (!website || !website.challengeVerified || website.status !== 'VERIFIED' || !originHost) {
        return {
          success: false,
          adUnitId: dto.adUnitId,
          format: dto.format || AdFormat.BANNER,
          tracking: { impressionUrl: '', clickUrl: '' },
          signedToken: '',
          isTestAd: false,
          expiresAt: new Date(now + 900000).toISOString(),
          noFillReason: 'WEB_ORIGIN_UNVERIFIED'
        };
      }
      if (originHost !== website.domain.toLowerCase()) {
        return {
          success: false,
          adUnitId: dto.adUnitId,
          format: dto.format || AdFormat.BANNER,
          tracking: { impressionUrl: '', clickUrl: '' },
          signedToken: '',
          isTestAd: false,
          expiresAt: new Date(now + 900000).toISOString(),
          noFillReason: 'WEB_ORIGIN_MISMATCH'
        };
      }
    }

    const adUnit = await this.db.findAdUnitById(dto.adUnitId);
    if (!adUnit || adUnit.appId !== app.id || !adUnit.isActive) {
      return {
        success: false,
        adUnitId: dto.adUnitId,
        format: dto.format || AdFormat.BANNER,
        tracking: { impressionUrl: '', clickUrl: '' },
        signedToken: '',
        isTestAd: false,
        expiresAt: new Date(now + 900000).toISOString(),
        noFillReason: 'AD_UNIT_NOT_FOUND_OR_INACTIVE'
      };
    }

    const adFormat = adUnit.format;
    // Callers may opt into test ads, but cannot opt out of a required test mode.
    const isTestMode = Boolean(dto.testMode || app.testModeEnabled || app.status !== AppStatus.APPROVED);
    if (app.status === AppStatus.REJECTED || app.status === AppStatus.SUSPENDED) {
      return {
        success: false,
        adUnitId: dto.adUnitId,
        format: adFormat,
        tracking: { impressionUrl: '', clickUrl: '' },
        signedToken: '',
        isTestAd: false,
        expiresAt: new Date(now + 900000).toISOString(),
        noFillReason: 'APP_NOT_APPROVED'
      };
    }

    // 2. Child-Directed & Privacy Consent Restrictions (COPPA / GDPR / India DPDP / US Privacy)
    const isChildDirected = Boolean(dto.consent?.coppaChildDirected);
    const country = (dto.device?.country || 'ZZ').toUpperCase();
    const gdprMissingConsent = Boolean(dto.consent?.gdprApplies) && !dto.consent?.gdprConsentString?.trim();
    const dpdpDenied = country === 'IN' && dto.consent?.dpdpConsent === false;
    const usPrivacyOptOut =
      typeof dto.consent?.usPrivacy === 'string' &&
      dto.consent.usPrivacy.length === 4 &&
      dto.consent.usPrivacy[2]?.toUpperCase() === 'Y';
    const nonPersonalizedOnly = isChildDirected || gdprMissingConsent || dpdpDenied || usPrivacyOptOut;

    const ipAddress = dto.device?.ip || '';
    const ipHash = !isChildDirected && ipAddress ? CryptoUtil.hashIpAddress(ipAddress, this.config.eventTokenSecret) : '';

    // 3. Find Eligible Active Campaigns
    const activeCampaigns = isTestMode ? [] : await this.db.listActiveCampaigns(adFormat);
    const history = isTestMode ? { impressions: 0, clicks: 0, rewardedViews: 0 } : await this.db.getFormatEventHistory(adFormat);
    const observedCtr = history.impressions > 0 ? history.clicks / history.impressions : 0;
    const observedRewardRate = history.impressions > 0 ? history.rewardedViews / history.impressions : 0;

    // 4. Filter Campaigns by Targeting & Budget Caps
    const eligibleCampaigns: { campaign: CampaignRecord; effectiveCpm: number }[] = [];

    for (const campaign of activeCampaigns) {
      // Must have approved creative
      if (!campaign.creative || campaign.creative.status !== CreativeStatus.APPROVED) {
        continue;
      }

      // Budget check
      if (campaign.spentTotal >= campaign.totalBudget || campaign.spentToday >= campaign.dailyBudget) {
        continue;
      }

      // Cap delivery using only the server-derived, HMAC-hashed request IP.
      // If no pseudonymous key is available, skip capped campaigns rather than bypassing their limit.
      if (campaign.frequencyCap) {
        if (!ipHash) continue;
        if (this.rateLimit) {
          const capDecision = await this.rateLimit.consume(
            `frequency-cap:${campaign.id}:${ipHash}`,
            campaign.frequencyCap.impressions,
            campaign.frequencyCap.windowSeconds * 1000,
          );
          if (!capDecision.allowed) continue;
        } else {
          const windowStart = new Date(now - campaign.frequencyCap.windowSeconds * 1000);
          const recentImpressions = await this.db.countRecentCampaignImpressions(campaign.id, ipHash, windowStart);
          if (recentImpressions >= campaign.frequencyCap.impressions) continue;
        }
      }

      // Prohibit child-directed behavioral targeting & restricted categories
      if (isChildDirected && campaign.targeting.categories?.some(cat => ['GAMBLING', 'ADULT', 'DATING', 'ALCOHOL'].includes(cat))) {
        continue;
      }

      // Country targeting check
      if (campaign.targeting.countries && campaign.targeting.countries.length > 0) {
        if (!campaign.targeting.countries.includes(country)) {
          continue;
        }
      }

      // Device targeting check
      const deviceType = dto.device?.deviceType || 'MOBILE';
      if (campaign.targeting.devices && campaign.targeting.devices.length > 0) {
        if (!campaign.targeting.devices.includes(deviceType)) {
          continue;
        }
      }

      // Android API level check
      if (dto.device?.androidSdkLevel && campaign.targeting.osVersions?.minAndroidApi) {
        if (dto.device.androidSdkLevel < campaign.targeting.osVersions.minAndroidApi) {
          continue;
        }
      }

      // Calculate Effective CPM (eCPM) for transparent auction comparison
      let effectiveCpm = campaign.bidAmount;
      if (campaign.pricingModel === PricingModel.CPC) {
        effectiveCpm = campaign.bidAmount * observedCtr * 1000;
      } else if (campaign.pricingModel === PricingModel.CPV) {
        effectiveCpm = campaign.bidAmount * observedRewardRate * 1000;
      }

      // Floor CPM check
      if (effectiveCpm < adUnit.floorCpm) {
        continue;
      }

      eligibleCampaigns.push({ campaign, effectiveCpm });
    }

    // 5. Auction Ranking Engine (Highest eCPM Wins)
    if (eligibleCampaigns.length > 0) {
      eligibleCampaigns.sort((a, b) => b.effectiveCpm - a.effectiveCpm);
      const winner = eligibleCampaigns[0];

      // Second-price clearing price calculation (aware of floor CPM)
      let clearingEffectiveCpm = adUnit.floorCpm;
      if (eligibleCampaigns.length > 1) {
        clearingEffectiveCpm = Math.max(adUnit.floorCpm, eligibleCampaigns[1].effectiveCpm + 0.01);
      } else {
        clearingEffectiveCpm = Math.max(adUnit.floorCpm, winner.effectiveCpm);
      }
      const winnerRate = winner.campaign.pricingModel === PricingModel.CPC
        ? observedCtr
        : winner.campaign.pricingModel === PricingModel.CPV ? observedRewardRate : 1;
      const clearingPrice = winner.campaign.pricingModel === PricingModel.CPM
        ? clearingEffectiveCpm
        : winnerRate > 0 ? clearingEffectiveCpm / (winnerRate * 1000) : 0;

      const nonce = CryptoUtil.generateNonce();
      const expiresAtMs = now + 15 * 60 * 1000; // 15-minute validity window

      const signedPayload: SignedTrackingPayload = {
        adId,
        campaignId: winner.campaign.id,
        creativeId: winner.campaign.creative!.id,
        adUnitId: adUnit.id,
        appId: app.id,
        publisherId: app.publisherId,
        advertiserId: winner.campaign.advertiserId,
        format: adFormat,
        pricingModel: winner.campaign.pricingModel,
        clearingPrice: Number(clearingPrice.toFixed(4)),
        publisherRevShare: this.config.platform.defaultPublisherRevShare,
        platformCommission: this.config.platform.defaultPlatformCommission,
        country,
        ipHash,
        userAgent: dto.device?.userAgent || '',
        testMode: false,
        issuedAt: now,
        expiresAt: expiresAtMs,
        nonce
      };

      const signedToken = this.generateSignedToken(signedPayload);
      const baseUrl = this.config.apiBaseUrl;

      this.metrics?.recordAdRequest(adFormat, true);
      return {
        success: true,
        adId,
        adUnitId: adUnit.id,
        format: adFormat,
        bidId: uuidv4(),
        creative: winner.campaign.creative,
        pricingModel: winner.campaign.pricingModel,
        effectiveCpm: winner.effectiveCpm,
        reward: adFormat === AdFormat.REWARDED
          ? { amount: adUnit.rewardAmount || 1, item: adUnit.rewardItem || 'Reward' }
          : undefined,
        tracking: {
          impressionUrl: `${baseUrl}/api/v1/event/impression?token=${signedToken}`,
          clickUrl: `${baseUrl}/api/v1/event/click?token=${signedToken}`,
          rewardUrl: adFormat === AdFormat.REWARDED ? `${baseUrl}/api/v1/event/reward?token=${signedToken}` : undefined,
          videoStartUrl: adFormat === AdFormat.REWARDED ? `${baseUrl}/api/v1/event/video-start?token=${signedToken}` : undefined,
          videoCompleteUrl: adFormat === AdFormat.REWARDED ? `${baseUrl}/api/v1/event/video-complete?token=${signedToken}` : undefined
        },
        signedToken,
        isTestAd: false,
        nonPersonalized: nonPersonalizedOnly,
        expiresAt: new Date(expiresAtMs).toISOString()
      };
    }

    // 6. Test Mode Handling for Development & Sideloaded APKs
    if (isTestMode) {
      const testCreative = this.getTestCreative(adFormat);
      const nonce = CryptoUtil.generateNonce();
      const expiresAtMs = now + 15 * 60 * 1000;

      const signedPayload: SignedTrackingPayload = {
        adId,
        campaignId: 'cmp_test_mode',
        creativeId: 'crt_test_mode',
        adUnitId: adUnit.id,
        appId: app.id,
        publisherId: app.publisherId,
        advertiserId: 'adv_test_mode',
        format: adFormat,
        pricingModel: PricingModel.CPM,
        clearingPrice: 0,
        publisherRevShare: 0,
        platformCommission: 0,
        country,
        ipHash,
        userAgent: dto.device?.userAgent || '',
        testMode: true,
        issuedAt: now,
        expiresAt: expiresAtMs,
        nonce
      };

      const signedToken = this.generateSignedToken(signedPayload);
      const baseUrl = this.config.apiBaseUrl;

      return {
        success: true,
        adId,
        adUnitId: adUnit.id,
        format: adFormat,
        bidId: 'bid_test_mode',
        creative: testCreative as any,
        pricingModel: PricingModel.CPM,
        effectiveCpm: 0,
        reward: adFormat === AdFormat.REWARDED
          ? { amount: adUnit.rewardAmount || 1, item: adUnit.rewardItem || 'Reward' }
          : undefined,
        tracking: {
          impressionUrl: `${baseUrl}/api/v1/event/impression?token=${signedToken}`,
          clickUrl: `${baseUrl}/api/v1/event/click?token=${signedToken}`,
          rewardUrl: adFormat === AdFormat.REWARDED ? `${baseUrl}/api/v1/event/reward?token=${signedToken}` : undefined,
          videoStartUrl: adFormat === AdFormat.REWARDED ? `${baseUrl}/api/v1/event/video-start?token=${signedToken}` : undefined,
          videoCompleteUrl: adFormat === AdFormat.REWARDED ? `${baseUrl}/api/v1/event/video-complete?token=${signedToken}` : undefined
        },
        signedToken,
        isTestAd: true,
        expiresAt: new Date(expiresAtMs).toISOString()
      };
    }

    // 7. Mediation Waterfall Fallback / No-Fill: Never show unapproved or ineligible ads
    const mediationWaterfall = this.mediation ? await this.mediation.resolveActiveWaterfall(adUnit.id) : [];
    this.metrics?.recordAdRequest(adFormat, false);
    return {
      success: false,
      adUnitId: adUnit.id,
      format: adFormat,
      tracking: { impressionUrl: '', clickUrl: '' },
      signedToken: '',
      isTestAd: false,
      nonPersonalized: nonPersonalizedOnly,
      mediationWaterfall: mediationWaterfall.length > 0 ? mediationWaterfall : undefined,
      expiresAt: new Date(now + 900000).toISOString(),
      noFillReason: mediationWaterfall.length > 0 ? 'MEDIATION_FALLBACK' : 'NO_ELIGIBLE_CAMPAIGN'
    };
  }

  private getTestCreative(format: AdFormat) {
    const base = {
      id: 'test_crt_' + format.toLowerCase(),
      campaignId: 'test_campaign',
      callToAction: 'Install Demo',
      landingUrl: 'https://admost.network/test-ad',
      status: CreativeStatus.APPROVED,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    switch (format) {
      case AdFormat.BANNER:
        return {
          ...base,
          title: 'QORVYNTARA TEST AD (320x50 Banner)',
          description: 'Verified test banner placement for Android SDK development.',
          assetUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=320&h=50&fit=crop',
          width: 320,
          height: 50,
          mimeType: 'image/png'
        };
      case AdFormat.INTERSTITIAL:
        return {
          ...base,
          title: 'QORVYNTARA TEST INTERSTITIAL',
          description: 'Full-screen test ad displayed between transitions.',
          assetUrl: 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=1080&h=1920&fit=crop',
          width: 1080,
          height: 1920,
          mimeType: 'image/png'
        };
      case AdFormat.REWARDED:
        return {
          ...base,
          title: 'QORVYNTARA TEST REWARDED VIDEO',
          description: 'Watch this 15-second test video to receive in-app reward verification.',
          assetUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
          videoDuration: 15,
          width: 1920,
          height: 1080,
          mimeType: 'video/mp4'
        };
      case AdFormat.NATIVE:
        return {
          ...base,
          title: 'QORVYNTARA Test Native Ad Headline',
          description: 'Custom-styled native ad components bound dynamically into host views.',
          assetUrl: 'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=512&h=512&fit=crop',
          width: 512,
          height: 512,
          mimeType: 'image/png'
        };
    }
  }
}
