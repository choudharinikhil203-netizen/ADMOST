import { BadRequestException } from '@nestjs/common';
import { LedgerAccountType, PayoutStatus, TrackingEventType } from '@admost/shared-types';
import { PostgresNormalizedRepository } from './postgres-repository';

describe('PostgresNormalizedRepository', () => {
  it('retries transactions on PostgreSQL serialization failure (40001) and commits on success', async () => {
    const queries: string[] = [];
    let attempt = 0;
    const client = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
        if (sql === 'BEGIN') return { rows: [] };
        if (sql === 'ROLLBACK' || sql === 'COMMIT') return { rows: [] };
        attempt += 1;
        if (attempt === 1) {
          const err: any = new Error('could not serialize access');
          err.code = '40001';
          throw err;
        }
        return { rows: [{ ok: true }] };
      }),
      release: jest.fn(),
    };
    const pool = { connect: jest.fn().mockResolvedValue(client) } as any;
    const repo = new PostgresNormalizedRepository(pool);

    const result = await repo.withTransaction(async tx => {
      const r = await tx.query('SELECT 1');
      return r.rows[0];
    });

    expect(result).toEqual({ ok: true });
    expect(queries).toEqual(['BEGIN', 'SELECT 1', 'ROLLBACK', 'BEGIN', 'SELECT 1', 'COMMIT']);
    expect(client.release).toHaveBeenCalledTimes(2);
  });

  it('settles a paid ad event atomically with row locks and hash-chained ledger entries', async () => {
    const executedSql: string[] = [];
    const client = {
      query: jest.fn(async (sql: string) => {
        executedSql.push(sql);
        if (sql.includes('FROM campaigns')) {
          return { rows: [{ id: 'camp-1', total_budget: '100.00', spent_total: '10.0000', status: 'ACTIVE' }] };
        }
        if (sql.includes('FROM financial_accounts WHERE user_id = $1 AND account_type = $2')) {
          return { rows: [{ id: 'acc-user', available_balance: '50.0000', pending_balance: '0.0000' }] };
        }
        if (sql.includes('FROM financial_accounts WHERE user_id IS NULL')) {
          return { rows: [{ id: 'acc-platform', available_balance: '10.0000', pending_balance: '0.0000' }] };
        }
        if (sql.includes('FROM ledger_entries ORDER BY')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO ad_events')) {
          return {
            rows: [{
              id: 'evt-1',
              ad_id: 'ad-1',
              event_type: TrackingEventType.AD_IMPRESSION,
              app_id: 'app-1',
              ad_unit_id: 'unit-1',
              campaign_id: 'camp-1',
              creative_id: 'cre-1',
              publisher_id: 'pub-1',
              advertiser_id: 'adv-1',
              ip_hash: 'hash-1',
              clearing_price: '1.0000',
              publisher_share: '0.7000',
              platform_fee: '0.3000',
              is_valid: true,
              is_test_mode: false,
              fraud_score: 0,
              nonce: 'nonce-1',
              created_at: new Date().toISOString(),
            }],
          };
        }
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    const pool = { connect: jest.fn().mockResolvedValue(client) } as any;
    const repo = new PostgresNormalizedRepository(pool);

    const settlement = await repo.settlePaidAdEventTx({
      adId: 'ad-1',
      eventType: TrackingEventType.AD_IMPRESSION,
      appId: 'app-1',
      adUnitId: 'unit-1',
      campaignId: 'camp-1',
      creativeId: 'cre-1',
      publisherId: 'pub-1',
      advertiserId: 'adv-1',
      ipHash: 'hash-1',
      clearingPrice: 1,
      publisherShare: 0.7,
      platformFee: 0.3,
      nonce: 'nonce-1',
      isTestMode: false,
    });

    expect(settlement.event.id).toBe('evt-1');
    expect(settlement.transactionId).toBeTruthy();
    expect(executedSql.some(s => s.includes('FOR UPDATE'))).toBe(true);
    expect(executedSql.some(s => s.includes('pg_advisory_xact_lock'))).toBe(true);
    expect(executedSql.filter(s => s.includes('INSERT INTO ledger_entries'))).toHaveLength(3);
  });

  it('reserves and rejects payouts inside locked transactions and rolls back on insufficient balance', async () => {
    const client = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM financial_accounts')) {
          return { rows: [{ id: 'acc-pub', available_balance: '20.0000', pending_balance: '0.0000' }] };
        }
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    const pool = { connect: jest.fn().mockResolvedValue(client) } as any;
    const repo = new PostgresNormalizedRepository(pool);

    await expect(
      repo.reservePayoutTx({
        publisherId: 'pub-1',
        amount: 50,
        method: 'BANK_TRANSFER',
        details: {},
        minimumThreshold: 50,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });

  it('anonymizes user and revokes keys on completePrivacyRequestTx', async () => {
    const executedSql: string[] = [];
    const client = {
      query: jest.fn(async (sql: string) => {
        executedSql.push(sql);
        if (sql.includes('FROM privacy_requests')) {
          return { rows: [{ id: 'req-1', email: 'user@example.test', status: 'PENDING', created_at: new Date().toISOString() }] };
        }
        if (sql.includes('FROM users')) {
          return { rows: [{ id: 'user-1' }] };
        }
        if (sql.includes('UPDATE privacy_requests')) {
          return {
            rows: [{
              id: 'req-1',
              email: 'user@example.test',
              status: 'COMPLETED',
              created_at: new Date().toISOString(),
              completed_at: new Date().toISOString(),
            }],
          };
        }
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    const pool = { connect: jest.fn().mockResolvedValue(client) } as any;
    const repo = new PostgresNormalizedRepository(pool);

    const completed = await repo.completePrivacyRequestTx('req-1');
    expect(completed?.status).toBe('COMPLETED');
    expect(executedSql.some(s => s.includes('UPDATE api_keys SET is_active = FALSE'))).toBe(true);
    expect(executedSql.some(s => s.includes('DELETE FROM websites'))).toBe(true);
    expect(executedSql).toContain('COMMIT');
  });
});
