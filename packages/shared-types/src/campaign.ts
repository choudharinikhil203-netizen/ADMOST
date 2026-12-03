export enum AdFormat {
  BANNER = 'BANNER',
  INTERSTITIAL = 'INTERSTITIAL',
  REWARDED = 'REWARDED',
  NATIVE = 'NATIVE'
}

export enum PricingModel {
  CPM = 'CPM', // Cost Per Mille (1,000 Impressions)
  CPC = 'CPC', // Cost Per Click
  CPV = 'CPV'  // Cost Per View (Video Completed)
}

export enum CampaignStatus {
  DRAFT = 'DRAFT',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  ACTIVE = 'ACTIVE',
  PAUSED = 'PAUSED',
  COMPLETED = 'COMPLETED',
  REJECTED = 'REJECTED'
}

export enum PacingStrategy {
  EVEN = 'EVEN',
  ASAP = 'ASAP'
}

export interface TargetingCriteria {
  countries: string[];            // ISO 2-letter codes, e.g. ["IN", "US", "GB"]
  devices: ('MOBILE' | 'TABLET' | 'DESKTOP')[];
  osVersions?: {
    minAndroidApi?: number;        // e.g. 26 (Android 8.0)
    maxAndroidApi?: number;
  };
  categories?: string[];          // IAB Content Categories e.g. ["IAB1", "IAB9"]
  excludeAppIds?: string[];
}

export interface FrequencyCap {
  impressions: number;
  windowSeconds: number;          // e.g. 3600 for 1 hour
}

export interface Campaign {
  id: string;
  advertiserId: string;
  name: string;
  format: AdFormat;
  pricingModel: PricingModel;
  bidAmount: number;              // In USD micro-units or standard decimals e.g. 1.50
  dailyBudget: number;            // Max daily spend in USD
  totalBudget: number;            // Total campaign budget in USD
  spentTotal: number;             // Running total spent from immutable ledger
  spentToday: number;             // Running daily spend
  status: CampaignStatus;
  pacing: PacingStrategy;
  targeting: TargetingCriteria;
  frequencyCap?: FrequencyCap;
  startDate: string;
  endDate?: string;
  creative?: Creative;
  createdAt: string;
  updatedAt: string;
}

export enum CreativeStatus {
  PENDING_REVIEW = 'PENDING_REVIEW',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED'
}

export interface Creative {
  id: string;
  campaignId: string;
  title: string;
  description?: string;
  assetUrl: string;               // CDN/S3 URL for image/video/html asset
  videoDuration?: number;         // In seconds for REWARDED/CPV ads
  companionUrl?: string;          // Optional end-card asset
  callToAction: string;           // e.g. "Install Now", "Learn More"
  landingUrl: string;             // Final destination URL after click tracking
  width?: number;                 // e.g. 320 for banner
  height?: number;                // e.g. 50 for banner
  mimeType: string;               // e.g. "image/png", "video/mp4"
  status: CreativeStatus;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCampaignRequest {
  name: string;
  format: AdFormat;
  pricingModel: PricingModel;
  bidAmount: number;
  dailyBudget: number;
  totalBudget: number;
  pacing: PacingStrategy;
  targeting: TargetingCriteria;
  frequencyCap?: FrequencyCap;
  startDate: string;
  endDate?: string;
  creative: {
    title: string;
    description?: string;
    assetUrl: string;
    videoDuration?: number;
    companionUrl?: string;
    callToAction: string;
    landingUrl: string;
    width?: number;
    height?: number;
    mimeType: string;
  };
}
