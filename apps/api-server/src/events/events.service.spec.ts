import { EventsService } from './events.service';
import { AdserverService } from '../adserver/adserver.service';
import { DatabaseService } from '../database/database.service';
import { FraudService } from '../fraud/fraud.service';
import {
  AdFormat,
  PricingModel,
  UserRole,
  LedgerAccountType,
  TrackingEventType
} from '@admost/shared-types';
import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

describe('EventsService & Financial Ledger Reconciliation', () => {
  let eventsService: EventsService;
  let adserver: AdserverService;
  let db: DatabaseService;
  const testDbFile = path.join(os.tmpdir(), `qorvyntara-${process.pid}-events.json`);
  const priorDatabaseFilePath = process.env.DATABASE_FILE_PATH;

  beforeEach(async () => {
    process.env.DATABASE_FILE_PATH = testDbFile;
    if (fs.existsSync(testDbFile)) {
      try { fs.unlinkSync(testDbFile); } catch {}
    }
    db = new DatabaseService();
    await db.onModuleInit();
    adserver = new AdserverService(db);
    eventsService = new EventsService(db, adserver, new FraudService(db));
  });

  afterAll(() => {
    if (fs.existsSync(testDbFile)) {
      try { fs.unlinkSync(testDbFile); } catch {}
    }
    if (priorDatabaseFilePath === undefined) delete process.env.DATABASE_FILE_PATH;
    else process.env.DATABASE_FILE_PATH = priorDatabaseFilePath;
  });

  it('should settle double-entry ledger entries and detect replay attacks', async () => {
    // 1. Setup Advertiser with funds
    const adv = await db.createUser({
      email: 'paying.adv@test.com',
      passwordHash: 'hash',
      fullName: 'Paying Advertiser',
      country: 'US',
      role: UserRole.ADVERTISER,
      verificationStatus: 'VERIFIED' as any,
      mfaEnabled: false
    });
    // Deposit $200.00
    await eventsService.depositFunds(adv.id, 200.00, 'PAYPAL_DEP_1');

    // 2. Setup Publisher
    const pub = await db.createUser({
      email: 'earning.pub@test.com',
      passwordHash: 'hash',
      fullName: 'Earning Publisher',
      country: 'IN',
      role: UserRole.PUBLISHER,
      verificationStatus: 'VERIFIED' as any,
      mfaEnabled: false
    });

    // 3. Generate signed tracking token for $5.00 CPM ($0.005 per impression)
    const token = adserver.generateSignedToken({
      adId: 'ad_settle_1',
      campaignId: 'cmp_settle_1',
      creativeId: 'crt_settle_1',
      adUnitId: 'unit_settle_1',
      appId: 'app_settle_1',
      publisherId: pub.id,
      advertiserId: adv.id,
      format: AdFormat.BANNER,
      pricingModel: PricingModel.CPM,
      clearingPrice: 5.00, // $5.00 CPM
      publisherRevShare: 0.70,
      platformCommission: 0.30,
      country: 'US',
      ipHash: 'test_ip_hash',
      testMode: false,
      issuedAt: Date.now(),
      expiresAt: Date.now() + 900000,
      nonce: 'unique_nonce_abc123'
    });

    // 4. Track Impression (First time: Valid)
    const res = await eventsService.trackImpression(token);
    expect(res.success).toBe(true);
    expect(res.eventId).toBeDefined();

    // 5. Verify Ledger Balances
    const advAcc = await db.getFinancialAccount(adv.id, LedgerAccountType.ADVERTISER);
    const pubAcc = await db.getFinancialAccount(pub.id, LedgerAccountType.PUBLISHER);
    const platAcc = await db.getPlatformRevenueAccount();

    // Total cost = $5.00 / 1000 = $0.005
    // Publisher = $0.005 * 0.70 = $0.0035
    // Platform = $0.005 * 0.30 = $0.0015
    expect(advAcc?.availableBalance).toBe(199.995);
    expect(pubAcc?.availableBalance).toBe(0.0035);
    expect(platAcc.availableBalance).toBe(0.0015);

    // 6. Verify Ledger Cryptographic Hash Chain
    const ledgerAudit = await db.verifyLedgerIntegrity();
    expect(ledgerAudit.valid).toBe(true);
    expect(ledgerAudit.inspectedCount).toBeGreaterThanOrEqual(4); // 1 deposit + 3 settlement entries

    // 7. Replay Attack Attempt: Re-using same token must be rejected!
    await expect(eventsService.trackImpression(token)).rejects.toThrow(BadRequestException);
  });

  it('blocks bot impressions before billing and records a fraud alert', async () => {
    const advertiser = await db.createUser({
      email: 'fraud-adv@test.com', passwordHash: 'hash', fullName: 'Fraud Test Advertiser',
      country: 'US', role: UserRole.ADVERTISER, verificationStatus: 'VERIFIED' as any, mfaEnabled: false,
    });
    const publisher = await db.createUser({
      email: 'fraud-pub@test.com', passwordHash: 'hash', fullName: 'Fraud Test Publisher',
      country: 'US', role: UserRole.PUBLISHER, verificationStatus: 'VERIFIED' as any, mfaEnabled: false,
    });
    await eventsService.depositFunds(advertiser.id, 10, 'fraud-test-deposit');

    const token = adserver.generateSignedToken({
      adId: 'fraud-ad-1', campaignId: 'fraud-campaign-1', creativeId: 'fraud-creative-1',
      adUnitId: 'fraud-unit-1', appId: 'fraud-app-1', publisherId: publisher.id,
      advertiserId: advertiser.id, format: AdFormat.BANNER, pricingModel: PricingModel.CPM,
      clearingPrice: 5, publisherRevShare: 0.7, platformCommission: 0.3, country: 'US',
      ipHash: 'bot-ip-hash', userAgent: 'Googlebot/2.1', testMode: false,
      issuedAt: Date.now(), expiresAt: Date.now() + 900000, nonce: 'bot-impression-nonce',
    });

    await expect(eventsService.trackImpression(token)).rejects.toThrow('AUTOMATED_BOT_DETECTED');
    expect(await db.isNonceSeen('bot-impression-nonce', TrackingEventType.AD_IMPRESSION)).toBe(false);
    expect((await db.getFinancialAccount(advertiser.id, LedgerAccountType.ADVERTISER))?.availableBalance).toBe(10);
    expect((await db.listFraudAlerts())[0].rule).toBe('BOT_USER_AGENT');
  });

  it('blocks excessive clicks before CPC billing', async () => {
    const advertiser = await db.createUser({
      email: 'click-adv@test.com', passwordHash: 'hash', fullName: 'Click Test Advertiser',
      country: 'US', role: UserRole.ADVERTISER, verificationStatus: 'VERIFIED' as any, mfaEnabled: false,
    });
    const publisher = await db.createUser({
      email: 'click-pub@test.com', passwordHash: 'hash', fullName: 'Click Test Publisher',
      country: 'US', role: UserRole.PUBLISHER, verificationStatus: 'VERIFIED' as any, mfaEnabled: false,
    });
    await eventsService.depositFunds(advertiser.id, 1, 'click-test-deposit');

    let blockedNonce = '';
    for (let index = 0; index < 13; index += 1) {
      const nonce = `click-burst-${index}`;
      const token = adserver.generateSignedToken({
        adId: `click-ad-${index}`, campaignId: 'click-campaign', creativeId: 'click-creative',
        adUnitId: 'click-unit', appId: 'click-app', publisherId: publisher.id,
        advertiserId: advertiser.id, format: AdFormat.BANNER, pricingModel: PricingModel.CPC,
        clearingPrice: 0.01, publisherRevShare: 0.7, platformCommission: 0.3, country: 'US',
        ipHash: 'same-ip-hash', userAgent: 'Mozilla/5.0', testMode: false,
        issuedAt: Date.now(), expiresAt: Date.now() + 900000, nonce,
      });
      await eventsService.trackImpression(token);
      if (index < 10) {
        await eventsService.trackClick(token);
      } else {
        blockedNonce = nonce;
        await expect(eventsService.trackClick(token)).rejects.toThrow('CLICK_SPAM_RATE_LIMIT_EXCEEDED');
      }
    }

    expect(await db.isNonceSeen(blockedNonce, TrackingEventType.AD_CLICK)).toBe(false);
    expect((await db.getFinancialAccount(advertiser.id, LedgerAccountType.ADVERTISER))?.availableBalance).toBeCloseTo(0.9);
    const alerts = await db.listFraudAlerts();
    expect(alerts[0].rule).toBe('CLICK_SPAM');
    expect(alerts).toHaveLength(1);
  });
});
