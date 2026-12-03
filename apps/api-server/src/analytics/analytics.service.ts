import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Logger
} from '@nestjs/common';
import { DatabaseService, PayoutRecord } from '../database/database.service';
import {
  LedgerAccountType,
  EntryType,
  PayoutStatus,
  TrackingEventType
} from '@admost/shared-types';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(private db: DatabaseService) {}

  // --------------------------------------------------------------------------
  // PUBLISHER ANALYTICS
  // --------------------------------------------------------------------------
  async getPublisherAnalytics(publisherId: string) {
    const events = await this.db.listAdEventsByPublisher(publisherId, 5000);
    const account = await this.db.getFinancialAccount(publisherId, LedgerAccountType.PUBLISHER);

    const validProductionEvents = events.filter(e => e.isValid && !e.isTestMode);
    const impressions = validProductionEvents.filter(e => e.eventType === TrackingEventType.AD_IMPRESSION);
    const clicks = validProductionEvents.filter(e => e.eventType === TrackingEventType.AD_CLICK);

    const totalImpressions = impressions.length;
    const totalClicks = clicks.length;
    const ctr = totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(2)) : 0;

    let estimatedEarnings = 0;
    for (const imp of impressions) estimatedEarnings += imp.publisherShare;
    for (const clk of clicks) estimatedEarnings += clk.publisherShare;

    const eCpm = totalImpressions > 0
      ? Number(((estimatedEarnings / totalImpressions) * 1000).toFixed(4))
      : 0;

    return {
      totalImpressions,
      totalClicks,
      ctr,
      eCpm,
      estimatedEarnings: Number(estimatedEarnings.toFixed(4)),
      finalizedBalance: account?.availableBalance || 0,
      lifetimeEarnings: account?.lifetimeEarnings || 0
    };
  }

  // --------------------------------------------------------------------------
  // ADVERTISER ANALYTICS
  // --------------------------------------------------------------------------
  async getAdvertiserAnalytics(advertiserId: string) {
    const campaigns = await this.db.listCampaignsByAdvertiser(advertiserId);
    const account = await this.db.getFinancialAccount(advertiserId, LedgerAccountType.ADVERTISER);
    const events = await this.db.listAdEventsByAdvertiser(advertiserId, 5000);

    const validProductionEvents = events.filter(e => e.isValid && !e.isTestMode);
    const impressions = validProductionEvents.filter(e => e.eventType === TrackingEventType.AD_IMPRESSION).length;
    const clicks = validProductionEvents.filter(e => e.eventType === TrackingEventType.AD_CLICK).length;
    const ctr = impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0;

    let totalSpend = 0;
    for (const c of campaigns) {
      totalSpend += c.spentTotal;
    }

    return {
      campaignsCount: campaigns.length,
      impressions,
      clicks,
      ctr,
      totalSpend: Number(totalSpend.toFixed(2)),
      availableBalance: account?.availableBalance || 0
    };
  }

  // --------------------------------------------------------------------------
  // ADMIN GLOBAL ANALYTICS
  // --------------------------------------------------------------------------
  async getGlobalNetworkAnalytics() {
    const apps = await this.db.listAllApps();
    const campaigns = await this.db.listAllCampaigns();
    const platformAcc = await this.db.getPlatformRevenueAccount();
    const ledgerCheck = await this.db.verifyLedgerIntegrity();

    return {
      totalApps: apps.length,
      activeCampaigns: campaigns.filter(c => c.status === 'ACTIVE').length,
      platformRevenue: platformAcc.availableBalance,
      lifetimePlatformRevenue: platformAcc.lifetimeEarnings,
      ledgerIntegrity: ledgerCheck.valid,
      totalAuditedEntries: ledgerCheck.inspectedCount
    };
  }

  // --------------------------------------------------------------------------
  // PAYOUT WORKFLOWS
  // --------------------------------------------------------------------------
  async requestPayout(publisherId: string, amount: number, method: string, details: Record<string, string>): Promise<PayoutRecord> {
    if (amount < 50.00) {
      throw new BadRequestException('Minimum payout threshold is $50.00 USD');
    }

    const payout = await this.db.reservePayoutFunds({
      publisherId,
      amount: Number(amount.toFixed(2)),
      currency: 'USD',
      method,
      details
    });

    await this.db.logAuditEvent({
      actorId: publisherId,
      action: 'PAYOUT_REQUESTED',
      resourceType: 'PAYOUT',
      resourceId: payout.id,
      changes: { amount, method }
    });

    return payout;
  }

  async listPublisherPayouts(publisherId: string): Promise<PayoutRecord[]> {
    return this.db.listPayoutsByPublisher(publisherId);
  }

  async adminListPayouts(status?: PayoutStatus): Promise<PayoutRecord[]> {
    return this.db.listAllPayouts(status);
  }

  async adminApprovePayout(adminId: string, payoutId: string, transactionRef: string): Promise<PayoutRecord> {
    const payouts = await this.db.listAllPayouts();
    const payout = payouts.find(p => p.id === payoutId);
    if (!payout) {
      throw new NotFoundException(`Payout ${payoutId} not found`);
    }
    if (payout.status !== PayoutStatus.PENDING) {
      throw new BadRequestException(`Payout is already ${payout.status}`);
    }

    const account = await this.db.getFinancialAccount(payout.publisherId, LedgerAccountType.PUBLISHER);
    if (!account) {
      throw new NotFoundException('Publisher financial account not found');
    }

    // Release from pending balance and record double-entry settlement
    account.pendingBalance = Number((account.pendingBalance - payout.amount).toFixed(4));

    const transactionId = uuidv4();
    await this.db.appendLedgerEntry({
      transactionId,
      accountId: account.id,
      accountType: LedgerAccountType.PUBLISHER,
      entryType: EntryType.DEBIT,
      amount: payout.amount,
      referenceId: payoutId,
      referenceType: 'PAYOUT_COMPLETED',
      description: `Settled withdrawal via ${payout.method} (Ref: ${transactionRef})`
    });

    const updated = await this.db.updatePayoutStatus(payoutId, PayoutStatus.COMPLETED, undefined, transactionRef);

    await this.db.logAuditEvent({
      actorId: adminId,
      action: 'PAYOUT_APPROVED',
      resourceType: 'PAYOUT',
      resourceId: payoutId,
      changes: { transactionRef }
    });

    return updated!;
  }

  async adminRejectPayout(adminId: string, payoutId: string, reason: string): Promise<PayoutRecord> {
    const payouts = await this.db.listAllPayouts();
    const payout = payouts.find(p => p.id === payoutId);
    if (!payout) {
      throw new NotFoundException(`Payout ${payoutId} not found`);
    }

    const updated = await this.db.rejectPayoutAndReleaseFunds(payoutId, reason);
    if (!updated) throw new NotFoundException(`Payout ${payoutId} not found`);

    await this.db.logAuditEvent({
      actorId: adminId,
      action: 'PAYOUT_REJECTED',
      resourceType: 'PAYOUT',
      resourceId: payoutId,
      changes: { reason }
    });

    return updated!;
  }
}
