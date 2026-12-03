import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  Logger
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { AdserverService } from '../adserver/adserver.service';
import {
  TrackingEventType,
  AdFormat,
  LedgerAccountType,
  EntryType,
  PricingModel,
  SignedTrackingPayload
} from '@admost/shared-types';
import { v4 as uuidv4 } from 'uuid';
import { FraudService } from '../fraud/fraud.service';

@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name);

  constructor(
    private db: DatabaseService,
    private adserverService: AdserverService,
    private readonly fraudService: FraudService,
  ) {}

  /**
   * Tracks an ad impression with cryptographic signature verification and ledger settlement
   */
  async trackImpression(token: string): Promise<{ success: boolean; eventId: string; landingUrl?: string }> {
    const payload = this.adserverService.verifyTrackingToken(token);

    // 1. Replay Protection: Check if this nonce has already recorded an impression
    const isReplay = await this.db.isNonceSeen(payload.nonce, TrackingEventType.AD_IMPRESSION);
    if (isReplay) {
      this.logger.warn(`Replay attempt detected for token nonce: ${payload.nonce}`);
      throw new BadRequestException('Duplicate impression event. Token has already been used.');
    }

    const traffic = payload.testMode
      ? { isAllowed: true, riskScore: 0 }
      : await this.fraudService.evaluateTraffic({
          ipHash: payload.ipHash,
          userAgent: payload.userAgent || '',
          appId: payload.appId,
          publisherId: payload.publisherId,
          adUnitId: payload.adUnitId,
          eventType: 'IMPRESSION',
        });
    if (!traffic.isAllowed) {
      throw new BadRequestException(traffic.reason || 'Invalid impression traffic');
    }

    // 2. Financial Ledger Settlement (CPM Billing: 1 impression = clearingPrice / 1000)
    let cost = 0;
    if (payload.pricingModel === PricingModel.CPM && !payload.testMode) {
      cost = Number((payload.clearingPrice / 1000).toFixed(6));
    }

    // Billable event, ledger changes, campaign spend, and event record are one persisted state change.
    const event = await this.recordEvent(payload, cost, 'AD_IMPRESSION', {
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
      clearingPrice: cost,
      publisherShare: Number((cost * payload.publisherRevShare).toFixed(6)),
      platformFee: Number((cost * payload.platformCommission).toFixed(6)),
      isValid: true,
      isTestMode: payload.testMode,
      fraudScore: traffic.riskScore,
      nonce: payload.nonce
    });

    return { success: true, eventId: event.id };
  }

  /**
   * Tracks an ad click, settles CPC billing if applicable, and returns destination landing URL
   */
  async trackClick(token: string): Promise<{ success: boolean; eventId: string; landingUrl: string }> {
    const payload = this.adserverService.verifyTrackingToken(token);

    const impression = await this.db.findAdEventByNonce(payload.nonce, TrackingEventType.AD_IMPRESSION);
    if (!impression) {
      throw new BadRequestException('A click cannot be recorded before its impression.');
    }

    // Replay check on click
    const isReplay = await this.db.isNonceSeen(payload.nonce, TrackingEventType.AD_CLICK);
    if (isReplay) {
      this.logger.warn(`Duplicate click attempt for nonce: ${payload.nonce}`);
      throw new BadRequestException('Duplicate click event.');
    }

    const traffic = payload.testMode
      ? { isAllowed: true, riskScore: 0 }
      : await this.fraudService.evaluateTraffic({
          ipHash: payload.ipHash,
          userAgent: payload.userAgent || '',
          appId: payload.appId,
          publisherId: payload.publisherId,
          adUnitId: payload.adUnitId,
          eventType: 'CLICK',
        });
    if (!traffic.isAllowed) {
      throw new BadRequestException(traffic.reason || 'Invalid click traffic');
    }

    // CPC Billing
    let cost = 0;
    if (payload.pricingModel === PricingModel.CPC && !payload.testMode) {
      cost = Number(payload.clearingPrice.toFixed(4));
    }

    const event = await this.recordEvent(payload, cost, 'AD_CLICK', {
      adId: payload.adId,
      eventType: TrackingEventType.AD_CLICK,
      appId: payload.appId,
      adUnitId: payload.adUnitId,
      campaignId: payload.campaignId,
      creativeId: payload.creativeId,
      publisherId: payload.publisherId,
      advertiserId: payload.advertiserId,
      ipHash: payload.ipHash,
      country: payload.country,
      clearingPrice: cost,
      publisherShare: Number((cost * payload.publisherRevShare).toFixed(4)),
      platformFee: Number((cost * payload.platformCommission).toFixed(4)),
      isValid: true,
      isTestMode: payload.testMode,
      fraudScore: traffic.riskScore,
      nonce: payload.nonce
    });

    // Lookup destination URL
    let landingUrl = 'https://admost.network';
    const campaign = await this.db.findCampaignById(payload.campaignId);
    const candidateLandingUrl = campaign?.creative?.landingUrl;
    if (candidateLandingUrl && this.isSafeHttpUrl(candidateLandingUrl)) {
      landingUrl = candidateLandingUrl;
    }

    return { success: true, eventId: event.id, landingUrl };
  }

  /**
   * Records a rewarded video start for duration and replay validation.
   */
  async trackVideoStart(token: string): Promise<{ success: boolean; eventId: string }> {
    const payload = this.adserverService.verifyTrackingToken(token);
    if (payload.format !== AdFormat.REWARDED) {
      throw new BadRequestException('Video start events are valid only for rewarded ads.');
    }
    if (!await this.db.findAdEventByNonce(payload.nonce, TrackingEventType.AD_IMPRESSION)) {
      throw new BadRequestException('A rewarded video must register its impression before playback starts.');
    }
    if (await this.db.isNonceSeen(payload.nonce, TrackingEventType.AD_LOADED)) {
      throw new BadRequestException('Video start event has already been recorded.');
    }
    const event = await this.db.recordAdEvent({
      adId: payload.adId,
      eventType: TrackingEventType.AD_LOADED,
      appId: payload.appId,
      adUnitId: payload.adUnitId,
      campaignId: payload.campaignId,
      creativeId: payload.creativeId,
      publisherId: payload.publisherId,
      advertiserId: payload.advertiserId,
      ipHash: payload.ipHash,
      country: payload.country,
      clearingPrice: 0,
      publisherShare: 0,
      platformFee: 0,
      isValid: true,
      isTestMode: payload.testMode,
      fraudScore: 0,
      nonce: payload.nonce
    });
    return { success: true, eventId: event.id };
  }

  /**
   * Validates a rewarded video completion and settles CPV billing.
   */
  async trackReward(token: string): Promise<{ success: boolean; eventId: string; rewardVerified: boolean }> {
    const payload = this.adserverService.verifyTrackingToken(token);
    if (payload.format !== AdFormat.REWARDED) {
      throw new BadRequestException('Reward events are valid only for rewarded ads.');
    }
    if (!await this.db.findAdEventByNonce(payload.nonce, TrackingEventType.AD_IMPRESSION)) {
      throw new BadRequestException('A rewarded video must register its impression before completion.');
    }
    if (await this.db.isNonceSeen(payload.nonce, TrackingEventType.AD_REWARD)) {
      throw new BadRequestException('Reward event has already been recorded.');
    }
    const start = await this.db.findAdEventByNonce(payload.nonce, TrackingEventType.AD_LOADED);
    if (!start) {
      throw new BadRequestException('A rewarded video must start before completion can be verified.');
    }
    const campaign = payload.testMode ? null : await this.db.findCampaignById(payload.campaignId);
    const durationSeconds = payload.testMode ? 15 : campaign?.creative?.videoDuration;
    if (!durationSeconds || Date.now() - Date.parse(start.createdAt) < durationSeconds * 1000 * 0.9) {
      throw new BadRequestException('Rewarded video completion was received before the minimum view duration.');
    }

    // CPV Billing
    let cost = 0;
    if (payload.pricingModel === PricingModel.CPV && !payload.testMode) {
      cost = Number(payload.clearingPrice.toFixed(4));
    }

    const event = await this.recordEvent(payload, cost, 'AD_REWARD', {
      adId: payload.adId,
      eventType: TrackingEventType.AD_REWARD,
      appId: payload.appId,
      adUnitId: payload.adUnitId,
      campaignId: payload.campaignId,
      creativeId: payload.creativeId,
      publisherId: payload.publisherId,
      advertiserId: payload.advertiserId,
      ipHash: payload.ipHash,
      country: payload.country,
      clearingPrice: cost,
      publisherShare: Number((cost * payload.publisherRevShare).toFixed(4)),
      platformFee: Number((cost * payload.platformCommission).toFixed(4)),
      isValid: true,
      isTestMode: payload.testMode,
      fraudScore: 0,
      nonce: payload.nonce
    });

    return { success: true, eventId: event.id, rewardVerified: true };
  }

  private recordEvent(
    payload: SignedTrackingPayload,
    cost: number,
    referenceType: string,
    event: Parameters<DatabaseService['recordAdEvent']>[0],
  ): ReturnType<DatabaseService['recordAdEvent']> {
    if (cost > 0 && !payload.testMode) {
      return this.db.settleAndRecordAdEvent(event, {
        totalCost: cost,
        publisherRevShare: payload.publisherRevShare,
        referenceType,
      });
    }
    return this.db.recordAdEvent(event);
  }

  /**
   * Advertiser Balance Deposit
   */
  async depositFunds(advertiserId: string, amount: number, paymentRef: string): Promise<any> {
    if (amount <= 0) {
      throw new BadRequestException('Deposit amount must be greater than zero');
    }

    const account = await this.db.getFinancialAccount(advertiserId, LedgerAccountType.ADVERTISER);
    if (!account) {
      throw new UnauthorizedException('Advertiser financial account not found');
    }

    const transactionId = uuidv4();
    const entry = await this.db.appendLedgerEntry({
      transactionId,
      accountId: account.id,
      accountType: LedgerAccountType.ADVERTISER,
      entryType: EntryType.CREDIT,
      amount: Number(amount.toFixed(2)),
      referenceId: paymentRef,
      referenceType: 'PAYMENT_PROCESSOR_DEPOSIT',
      description: `Account balance deposit via verified payment processor`
    });

    await this.db.logAuditEvent({
      actorId: advertiserId,
      action: 'FUNDS_DEPOSITED',
      resourceType: 'FINANCIAL_ACCOUNT',
      resourceId: account.id,
      changes: { amount, balanceAfter: entry.balanceAfter }
    });

    return {
      success: true,
      amount,
      balanceAfter: entry.balanceAfter,
      entryHash: entry.entryHash
    };
  }

  async listAccountLedger(userId: string, accountType: LedgerAccountType) {
    const account = await this.db.getFinancialAccount(userId, accountType);
    if (!account) return [];
    return this.db.listLedgerEntries(account.id);
  }

  async listAllLedgerEntries() {
    return this.db.listLedgerEntries();
  }

  private isSafeHttpUrl(value: string): boolean {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }
}
