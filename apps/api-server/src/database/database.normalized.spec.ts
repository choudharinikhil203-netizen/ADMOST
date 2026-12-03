import { Pool } from 'pg';
import {
  AdFormat,
  BusinessType,
  OwnershipVerificationMethod,
  PricingModel,
  TrackingEventType,
  UserRole,
  VerificationStatus,
} from '@admost/shared-types';
import { DatabaseService } from './database.service';
import { Phase2Repository } from './database.phase2';

const ALL_TABLES = [
  'users',
  'api_keys',
  'apps',
  'ad_units',
  'campaigns',
  'creatives',
  'financial_accounts',
  'ledger_entries',
  'payout_requests',
  'ad_events',
  'fraud_alerts',
  'audit_logs',
  'privacy_requests',
  'advertiser_profiles',
  'publisher_profiles',
  'websites',
  'verification_events',
  'mediation_configs',
];

describe('DatabaseService Normalized Multi-Instance PostgreSQL Mode', () => {
  const priorDatabaseUrl = process.env.DATABASE_URL;
  const priorDatabaseMode = process.env.DATABASE_MODE;
  const priorNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    process.env.DATABASE_URL = 'postgresql://admost:test@localhost:5432/admost_test';
    process.env.DATABASE_MODE = 'normalized';
    process.env.NODE_ENV = 'development';
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (priorDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = priorDatabaseUrl;
    if (priorDatabaseMode === undefined) delete process.env.DATABASE_MODE;
    else process.env.DATABASE_MODE = priorDatabaseMode;
    if (priorNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = priorNodeEnv;
  });

  it('allows multiple concurrent API instances without single-writer advisory locks and delegates Phase2Repository', async () => {
    const query = jest.spyOn(Pool.prototype, 'query') as jest.SpyInstance;
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM pg_tables')) {
        return { rows: ALL_TABLES.map(tablename => ({ tablename })) };
      }
      if (sql.includes('INSERT INTO advertiser_profiles')) {
        return {
          rows: [{
            id: 'adv-prof-1',
            user_id: 'user-adv-1',
            company_name: 'Acme Ads',
            company_website: 'https://acme.example',
            business_type: BusinessType.SMB,
            billing_address: { line1: '1 Main', city: 'NY', postalCode: '10001', country: 'US' },
            contact_email: 'ads@acme.example',
            verification_status: 'PENDING',
            verification_documents: [],
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }],
        };
      }
      if (sql.includes('INSERT INTO websites')) {
        return {
          rows: [{
            id: 'web-1',
            publisher_id: 'user-pub-1',
            domain: 'publisher.example',
            name: 'Publisher Site',
            ownership_verification_method: OwnershipVerificationMethod.DNS_TXT,
            challenge_token: 'admost-verify=abc',
            challenge_verified: false,
            status: 'PENDING',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }],
        };
      }
      return { rows: [] };
    });
    const end = jest.spyOn(Pool.prototype, 'end') as jest.SpyInstance;
    end.mockResolvedValue(undefined);

    const instanceA = new DatabaseService();
    const instanceB = new DatabaseService();
    await instanceA.onModuleInit();
    await instanceB.onModuleInit();

    expect(instanceA.getPostgresRepository()).toBeDefined();
    expect(instanceB.getPostgresRepository()).toBeDefined();

    // Neither instance should take the legacy single-writer advisory lock
    expect(query).not.toHaveBeenCalledWith(expect.stringContaining('pg_try_advisory_lock'), expect.anything());

    const phase2 = new Phase2Repository(
      () => instanceA.getPhase2State(),
      () => instanceA.persistPhase2(),
      () => instanceA.getPostgresRepository(),
    );

    const profile = await phase2.createAdvertiserProfile({
      userId: 'user-adv-1',
      companyName: 'Acme Ads',
      companyWebsite: 'https://acme.example',
      businessType: BusinessType.SMB,
      billingAddress: { line1: '1 Main', city: 'NY', postalCode: '10001', country: 'US' },
      contactEmail: 'ads@acme.example',
    });
    expect(profile.id).toBe('adv-prof-1');

    const site = await phase2.createWebsite({
      publisherId: 'user-pub-1',
      domain: 'publisher.example',
      name: 'Publisher Site',
      ownershipVerificationMethod: OwnershipVerificationMethod.DNS_TXT,
    });
    expect(site.domain).toBe('publisher.example');

    await instanceA.onModuleDestroy();
    await instanceB.onModuleDestroy();
  });

  it('blocks startup if normalized PostgreSQL schema tables are missing', async () => {
    const query = jest.spyOn(Pool.prototype, 'query') as jest.SpyInstance;
    query.mockResolvedValue({ rows: [{ tablename: 'users' }] });
    const end = jest.spyOn(Pool.prototype, 'end') as jest.SpyInstance;
    end.mockResolvedValue(undefined);

    const instance = new DatabaseService();
    await expect(instance.onModuleInit()).rejects.toThrow('Normalized PostgreSQL schema incomplete');
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('handles concurrent ad settlements across instances with deadlock retry and rollback on failure', async () => {
    let serializeFailureCount = 0;
    let advBalance = 10.0;

    const makeClient = () => ({
      query: jest.fn(async (sql: string, params?: any[]) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
        if (sql.includes('FROM campaigns')) {
          return { rows: [{ id: 'camp-1', total_budget: '100.00', spent_total: '0.00', status: 'ACTIVE' }] };
        }
        if (sql.includes('INSERT INTO financial_accounts')) return { rows: [] };
        if (sql.includes('FROM financial_accounts WHERE user_id = $1 AND account_type = $2')) {
          const accountType = params?.[1];
          if (accountType === 'ADVERTISER') {
            if (serializeFailureCount === 0) {
              serializeFailureCount += 1;
              const err: any = new Error('deadlock detected');
              err.code = '40P01';
              throw err;
            }
            return { rows: [{ id: 'acc-adv', available_balance: String(advBalance), pending_balance: '0' }] };
          }
          return { rows: [{ id: 'acc-pub', available_balance: '0', pending_balance: '0' }] };
        }
        if (sql.includes('FROM financial_accounts WHERE user_id IS NULL')) {
          return { rows: [{ id: 'acc-plat', available_balance: '0', pending_balance: '0' }] };
        }
        if (sql.includes('pg_advisory_xact_lock')) return { rows: [] };
        if (sql.includes('FROM ledger_entries ORDER BY')) return { rows: [] };
        if (sql.includes('INSERT INTO ad_events')) {
          advBalance = Number((advBalance - Number(params?.[11] || 0)).toFixed(4));
          return {
            rows: [{
              id: 'evt-' + Math.random().toString(36).slice(2, 8),
              ad_id: params?.[1],
              event_type: params?.[2],
              ip_hash: 'ip-1',
              clearing_price: String(params?.[11] || 0),
              publisher_share: String(params?.[12] || 0),
              platform_fee: String(params?.[13] || 0),
              is_valid: true,
              is_test_mode: false,
              fraud_score: 0,
              nonce: params?.[15],
              created_at: new Date().toISOString(),
            }],
          };
        }
        return { rows: [] };
      }),
      release: jest.fn(),
    });

    const query = jest.spyOn(Pool.prototype, 'query') as jest.SpyInstance;
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM pg_tables')) return { rows: ALL_TABLES.map(tablename => ({ tablename })) };
      return { rows: [] };
    });
    const connect = jest.spyOn(Pool.prototype, 'connect') as jest.SpyInstance;
    connect.mockImplementation(async () => makeClient() as any);
    const end = jest.spyOn(Pool.prototype, 'end') as jest.SpyInstance;
    end.mockResolvedValue(undefined);

    const instanceA = new DatabaseService();
    const instanceB = new DatabaseService();
    await instanceA.onModuleInit();
    await instanceB.onModuleInit();

    const baseEvent = {
      adId: 'ad-1',
      eventType: TrackingEventType.AD_IMPRESSION,
      appId: 'app-1',
      adUnitId: 'unit-1',
      campaignId: 'camp-1',
      creativeId: 'cre-1',
      publisherId: 'pub-1',
      advertiserId: 'adv-1',
      ipHash: 'ip-hash',
      clearingPrice: 2.0,
      publisherShare: 1.4,
      platformFee: 0.6,
      isValid: true,
      isTestMode: false,
      fraudScore: 0,
    };

    const [ev1, ev2] = await Promise.all([
      instanceA.settleAndRecordAdEvent({ ...baseEvent, nonce: 'n-1' }, { totalCost: 2.0, publisherRevShare: 0.7, referenceType: 'AD_EVENT' }),
      instanceB.settleAndRecordAdEvent({ ...baseEvent, nonce: 'n-2' }, { totalCost: 2.0, publisherRevShare: 0.7, referenceType: 'AD_EVENT' }),
    ]);

    expect(ev1.id).toBeTruthy();
    expect(ev2.id).toBeTruthy();
    expect(serializeFailureCount).toBe(1);

    // Exceeding remaining advertiser balance should roll back cleanly
    await expect(
      instanceA.settleAndRecordAdEvent({ ...baseEvent, nonce: 'n-3' }, { totalCost: 50.0, publisherRevShare: 0.7, referenceType: 'AD_EVENT' }),
    ).rejects.toThrow('Insufficient funds');

    await instanceA.onModuleDestroy();
    await instanceB.onModuleDestroy();
  });
});
