import { DatabaseService } from './database.service';
import { Phase2Repository } from './database.phase2';
import { UserRole, VerificationStatus, LedgerAccountType, EntryType, TrackingEventType } from '@admost/shared-types';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

describe('DatabaseService & Immutable Financial Ledger', () => {
  let db: DatabaseService;
  const testDbFile = path.join(os.tmpdir(), `qorvyntara-${process.pid}-database-service.json`);
  const priorDatabaseFilePath = process.env.DATABASE_FILE_PATH;

  beforeEach(async () => {
    process.env.DATABASE_FILE_PATH = testDbFile;
    // Clean up test data before test
    if (fs.existsSync(testDbFile)) {
      try {
        fs.unlinkSync(testDbFile);
      } catch {}
    }
    db = new DatabaseService();
    await db.onModuleInit();
  });

  afterAll(() => {
    if (fs.existsSync(testDbFile)) {
      try {
        fs.unlinkSync(testDbFile);
      } catch {}
    }
    if (priorDatabaseFilePath === undefined) delete process.env.DATABASE_FILE_PATH;
    else process.env.DATABASE_FILE_PATH = priorDatabaseFilePath;
  });

  it('should create and retrieve a user with an associated financial account', async () => {
    const user = await db.createUser({
      email: 'publisher@admost.com',
      passwordHash: 'hashed_password_sample',
      fullName: 'Alice Publisher',
      country: 'IN',
      role: UserRole.PUBLISHER,
      verificationStatus: VerificationStatus.UNVERIFIED,
      mfaEnabled: false
    });

    expect(user.id).toBeDefined();
    expect(user.email).toBe('publisher@admost.com');

    const retrieved = await db.findUserByEmail('publisher@admost.com');
    expect(retrieved).not.toBeNull();
    expect(retrieved?.fullName).toBe('Alice Publisher');

    const account = await db.getFinancialAccount(user.id, LedgerAccountType.PUBLISHER);
    expect(account).not.toBeNull();
    expect(account?.availableBalance).toBe(0);
  });

  it('should execute immutable ledger transactions and verify chain integrity', async () => {
    // 1. Create advertiser
    const advertiser = await db.createUser({
      email: 'advertiser@admost.com',
      passwordHash: 'hashed_secret',
      fullName: 'Bob Advertiser',
      country: 'US',
      role: UserRole.ADVERTISER,
      verificationStatus: VerificationStatus.VERIFIED,
      mfaEnabled: false
    });

    const account = await db.getFinancialAccount(advertiser.id, LedgerAccountType.ADVERTISER);
    expect(account).not.toBeNull();

    // 2. Deposit funds: Credit \$500.00
    const entry1 = await db.appendLedgerEntry({
      transactionId: 'tx-deposit-001',
      accountId: account!.id,
      accountType: LedgerAccountType.ADVERTISER,
      entryType: EntryType.CREDIT,
      amount: 500.00,
      referenceId: 'dep-stripe-12345',
      referenceType: 'DEPOSIT',
      description: 'Initial account balance deposit'
    });

    expect(entry1.balanceAfter).toBe(500.00);
    expect(entry1.previousHash).toBe('0000000000000000000000000000000000000000000000000000000000000000');
    expect(entry1.entryHash).toHaveLength(64);

    // 3. Campaign spend: Debit \$50.00
    const entry2 = await db.appendLedgerEntry({
      transactionId: 'tx-spend-002',
      accountId: account!.id,
      accountType: LedgerAccountType.ADVERTISER,
      entryType: EntryType.DEBIT,
      amount: 50.00,
      referenceId: 'cmp-boost-banner',
      referenceType: 'CAMPAIGN_SPEND',
      description: 'Daily ad delivery spend'
    });

    expect(entry2.balanceAfter).toBe(450.00);
    expect(entry2.previousHash).toBe(entry1.entryHash);

    // 4. Verify chain integrity
    const integrity = await db.verifyLedgerIntegrity();
    expect(integrity.valid).toBe(true);
    expect(integrity.inspectedCount).toBe(2);
  });

  it('should reject debit when balance is insufficient', async () => {
    const user = await db.createUser({
      email: 'poor_advertiser@admost.com',
      passwordHash: 'hash',
      fullName: 'No Funds',
      country: 'GB',
      role: UserRole.ADVERTISER,
      verificationStatus: VerificationStatus.VERIFIED,
      mfaEnabled: false
    });

    const account = await db.getFinancialAccount(user.id, LedgerAccountType.ADVERTISER);

    await expect(
      db.appendLedgerEntry({
        transactionId: 'tx-overdraft-test',
        accountId: account!.id,
        accountType: LedgerAccountType.ADVERTISER,
        entryType: EntryType.DEBIT,
        amount: 100.00,
        referenceId: 'fail-ref',
        referenceType: 'SPEND',
        description: 'Should fail due to zero balance'
      })
    ).rejects.toThrow('Insufficient funds');
  });

  it('rolls back ledger, balances, campaign spend, and event when atomic settlement cannot persist', async () => {
    const advertiser = await db.createUser({
      email: 'atomic-advertiser@admost.test', passwordHash: 'hash', fullName: 'Atomic Advertiser', country: 'US',
      role: UserRole.ADVERTISER, verificationStatus: VerificationStatus.VERIFIED, mfaEnabled: false,
    });
    const publisher = await db.createUser({
      email: 'atomic-publisher@admost.test', passwordHash: 'hash', fullName: 'Atomic Publisher', country: 'US',
      role: UserRole.PUBLISHER, verificationStatus: VerificationStatus.VERIFIED, mfaEnabled: false,
    });
    const advertiserAccount = await db.getFinancialAccount(advertiser.id, LedgerAccountType.ADVERTISER);
    await db.appendLedgerEntry({
      transactionId: 'atomic-test-deposit', accountId: advertiserAccount!.id,
      accountType: LedgerAccountType.ADVERTISER, entryType: EntryType.CREDIT, amount: 5,
      referenceId: 'atomic-test-deposit', referenceType: 'TEST_DEPOSIT', description: 'Test funding',
    });
    const priorLedger = await db.listLedgerEntries(undefined, 100);
    const failPersistence = jest.spyOn(db as any, 'saveState').mockRejectedValueOnce(new Error('disk write failed'));

    await expect(db.settleAndRecordAdEvent({
      adId: 'atomic-ad-1',
      eventType: TrackingEventType.AD_IMPRESSION,
      publisherId: publisher.id,
      advertiserId: advertiser.id,
      ipHash: 'hashed-ip',
      clearingPrice: 1,
      publisherShare: 0.7,
      platformFee: 0.3,
      isValid: true,
      isTestMode: false,
      fraudScore: 0,
      nonce: 'atomic-event-nonce',
    }, { totalCost: 1, publisherRevShare: 0.7, referenceType: 'AD_IMPRESSION' })).rejects.toThrow('disk write failed');

    const afterLedger = await db.listLedgerEntries(undefined, 100);
    const advertiserAfter = await db.getFinancialAccount(advertiser.id, LedgerAccountType.ADVERTISER);
    const publisherAfter = await db.getFinancialAccount(publisher.id, LedgerAccountType.PUBLISHER);
    expect(afterLedger).toHaveLength(priorLedger.length);
    expect(advertiserAfter?.availableBalance).toBe(5);
    expect(publisherAfter?.availableBalance).toBe(0);
    expect(await db.findAdEventByNonce('atomic-event-nonce', TrackingEventType.AD_IMPRESSION)).toBeNull();
    expect((await db.verifyLedgerIntegrity()).valid).toBe(true);
    failPersistence.mockRestore();
  });

  it('atomically reserves payout funds and restores them on rejection', async () => {
    const publisher = await db.createUser({
      email: 'payout-publisher@admost.test', passwordHash: 'hash', fullName: 'Payout Publisher', country: 'IN',
      role: UserRole.PUBLISHER, verificationStatus: VerificationStatus.VERIFIED, mfaEnabled: false,
    });
    const account = await db.getFinancialAccount(publisher.id, LedgerAccountType.PUBLISHER);
    await db.appendLedgerEntry({
      transactionId: 'payout-funding', accountId: account!.id,
      accountType: LedgerAccountType.PUBLISHER, entryType: EntryType.CREDIT, amount: 75,
      referenceId: 'payout-funding', referenceType: 'TEST_EARNING', description: 'Test publisher earning',
    });

    const payout = await db.reservePayoutFunds({
      publisherId: publisher.id, amount: 50, currency: 'USD', method: 'UPI', details: { vpa: 'publisher@test' },
    });
    expect(payout.status).toBe('PENDING');
    expect((await db.getFinancialAccount(publisher.id, LedgerAccountType.PUBLISHER))?.availableBalance).toBe(25);
    expect((await db.getFinancialAccount(publisher.id, LedgerAccountType.PUBLISHER))?.pendingBalance).toBe(50);

    const rejected = await db.rejectPayoutAndReleaseFunds(payout.id, 'Invalid payout details');
    expect(rejected?.status).toBe('REJECTED');
    expect((await db.getFinancialAccount(publisher.id, LedgerAccountType.PUBLISHER))?.availableBalance).toBe(75);
    expect((await db.getFinancialAccount(publisher.id, LedgerAccountType.PUBLISHER))?.pendingBalance).toBe(0);
  });

  it('anonymizes the account and removes linked profile and website data on completed erasure', async () => {
    const publisher = await db.createUser({
      email: 'erase-publisher@admost.test', passwordHash: 'secret', fullName: 'Erase Publisher', country: 'IN',
      role: UserRole.PUBLISHER, verificationStatus: VerificationStatus.VERIFIED, mfaEnabled: false,
    });
    const repo = new Phase2Repository(db.getPhase2State(), () => db.persistPhase2());
    await repo.createPublisherProfile({
      userId: publisher.id, publisherType: 'INDIVIDUAL' as any, contactEmail: publisher.email,
    });
    await repo.createWebsite({
      publisherId: publisher.id, domain: 'erase.example', name: 'Erase site', ownershipVerificationMethod: 'DNS_TXT' as any,
    });
    const request = await db.createPrivacyRequest(publisher.email, 'Erase my data');

    await db.completePrivacyRequest(request.id);

    const erasedUser = await db.findUserById(publisher.id);
    expect(erasedUser?.email).toContain('@redacted.invalid');
    expect(erasedUser?.isActive).toBe(false);
    expect(await repo.findPublisherProfileByUserId(publisher.id)).toBeNull();
    expect(await repo.listWebsitesByPublisher(publisher.id)).toHaveLength(0);
  });
});
