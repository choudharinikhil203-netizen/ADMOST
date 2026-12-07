import { AdFormat, Creative, PricingModel } from './campaign';

export interface DeviceContext {
  ip: string;
  userAgent: string;
  deviceType: 'MOBILE' | 'TABLET' | 'DESKTOP';
  deviceMake?: string;
  deviceModel?: string;
  osName: string;
  osVersion: string;
  androidSdkLevel?: number;
  screenWidth?: number;
  screenHeight?: number;
  language?: string;
  country: string; // Resolved ISO 2-letter code
  carrier?: string;
  connectionType?: 'WIFI' | 'CELLULAR' | 'ETHERNET' | 'UNKNOWN';
}

export interface PrivacyConsent {
  gdprConsentString?: string;
  gdprApplies?: boolean;
  dpdpConsent?: boolean; // India DPDP compliance
  usPrivacy?: string;    // IAB US Privacy string e.g. "1YNN"
  coppaChildDirected?: boolean; // Under COPPA & DPDP: false personalizes, true blocks personalized ads
}

export interface AdRequestPayload {
  adUnitId: string;
  appId: string;
  sdkVersion: string;
  format?: AdFormat;
  device: DeviceContext;
  consent: PrivacyConsent;
  testMode?: boolean;
}

export interface TrackingUrls {
  impressionUrl: string;
  clickUrl: string;
  videoStartUrl?: string;
  videoMidpointUrl?: string;
  videoCompleteUrl?: string;
  rewardUrl?: string;
}

export interface MediationWaterfallEntry {
  provider: string;
  placementId: string;
  appKeyOrId?: string;
  priority: number;
  ecpmFloor: number;
  adapterConfigured: boolean;
}

export interface AdResponsePayload {
  success: boolean;
  adId?: string;
  adUnitId: string;
  format: AdFormat;
  bidId?: string;
  creative?: Creative;
  pricingModel?: PricingModel;
  effectiveCpm?: number;
  reward?: { amount: number; item: string };
  tracking: TrackingUrls;
  signedToken: string;
  isTestAd: boolean;
  nonPersonalized?: boolean;
  mediationWaterfall?: MediationWaterfallEntry[];
  expiresAt: string;
  noFillReason?: string;
}

export interface AuctionCandidate {
  campaignId: string;
  advertiserId: string;
  creative: Creative;
  pricingModel: PricingModel;
  bidAmount: number;
  estimatedCtr: number;
  estimatedCvr: number;
  effectiveCpm: number;
  priorityScore: number;
}

export interface AuctionLogRecord {
  id: string;
  adUnitId: string;
  appId: string;
  timestamp: string;
  candidatesCount: number;
  winnerCampaignId?: string;
  winningBid: number;
  clearingPrice: number;
  currency: string;
  isTestAuction: boolean;
}
