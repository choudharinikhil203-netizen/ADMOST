import { AdFormat, PricingModel } from './campaign';

export enum TrackingEventType {
  AD_REQUEST = 'ad_request',
  AD_RESPONSE = 'ad_response',
  AD_LOADED = 'ad_loaded',
  AD_IMPRESSION = 'ad_impression',
  AD_CLICK = 'ad_click',
  AD_REWARD = 'ad_reward',
  AD_CONVERSION = 'ad_conversion',
  AD_ERROR = 'ad_error'
}

export interface SignedTrackingPayload {
  adId: string;
  campaignId: string;
  creativeId: string;
  adUnitId: string;
  appId: string;
  publisherId: string;
  advertiserId: string;
  format: AdFormat;
  pricingModel: PricingModel;
  clearingPrice: number;
  publisherRevShare: number; // e.g. 0.70 (70% to publisher)
  platformCommission: number;// e.g. 0.30 (30% to ADMOST platform)
  country: string;
  ipHash: string;
  userAgent?: string;
  testMode: boolean;
  issuedAt: number;
  expiresAt: number;
  nonce: string;
}

export interface TrackEventRequest {
  token: string;
  eventType: TrackingEventType;
  clientTimestamp: number;
  metadata?: Record<string, any>;
}

export interface TrackEventResponse {
  success: boolean;
  eventId: string;
  eventType: TrackingEventType;
  recorded: boolean;
  message?: string;
}
