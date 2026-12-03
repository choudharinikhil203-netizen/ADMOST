import { BadRequestException, Logger } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { v4 as uuidv4 } from 'uuid';
import {
  AdFormat,
  AdvertiserVerificationStatus,
  AppPlatform,
  AppStatus,
  BusinessType,
  CampaignStatus,
  CreativeStatus,
  EntryType,
  FinancialAccount,
  LedgerAccountType,
  LedgerEntry,
  OwnershipVerificationMethod,
  PayoutMethodType,
  PayoutStatus,
  PricingModel,
  PublisherType,
  PublisherVerificationStatus,
  TrackingEventType,
  UserRole,
  VerificationStatus,
} from '@admost/shared-types';
import { CryptoUtil } from '../common/utils/crypto.util';
import type {
  AdEventRecord,
  AdUnitRecord,
  AppRecord,
  ApiKeyRecord,
  CampaignRecord,
  CreativeRecord,
  PayoutRecord,
  PrivacyRequestRecord,
  UserRecord,
} from './database.service';
import type {
  AdvertiserProfileRecord,
  PublisherProfileRecord,
  WebsiteRecord,
} from './database.phase2';
import type { MediationPlacementConfig, MediationProvider } from '../mediation/mediation.service';

const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';
const LEDGER_CHAIN_LOCK_KEY_1 = 1872660;
const LEDGER_CHAIN_LOCK_KEY_2 = 1;

const REQUIRED_NORMALIZED_TABLES = [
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

export interface PaidAdEventSettlementInput {
  adId: string;
  eventType: TrackingEventType;
  appId: string;
  adUnitId: string;
  campaignId: string;
  creativeId: string;
  publisherId: string;
  advertiserId: string;
  ipHash: string;
  country?: string;
  clearingPrice: number;
  publisherShare: number;
  platformFee: number;
  nonce: string;
  isTestMode: boolean;
}

export class PostgresNormalizedRepository {
  private readonly logger = new Logger(PostgresNormalizedRepository.name);

  constructor(private readonly pool: Pool) {}

  /**
   * Executes a multi-statement PostgreSQL transaction with automatic rollback
   * and bounded retry on serialization failure (40001) or deadlock (40P01).
   */
  async withTransaction<T>(
    work: (client: PoolClient) => Promise<T>,
    maxRetries: number = 3,
  ): Promise<T> {
    let attempt = 0;
    while (true) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work(client);
        await client.query('COMMIT');
        return result;
      } catch (err: any) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackErr: any) {
          this.logger.error(`Rollback failed: ${rollbackErr?.message || rollbackErr}`);
        }
        const pgCode = err?.code;
        if ((pgCode === '40001' || pgCode === '40P01') && attempt < maxRetries) {
          attempt += 1;
          this.logger.warn(`Retrying PostgreSQL transaction after ${pgCode} (attempt ${attempt}/${maxRetries})`);
          continue;
        }
        throw err;
      } finally {
        client.release();
      }
    }
  }

  /**
   * Verifies that all required normalized PostgreSQL tables exist.
   */
  async verifySchemaReady(): Promise<{ ready: boolean; missingTables: string[] }> {
    const res = await this.pool.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = ANY($1::text[])`,
      [REQUIRED_NORMALIZED_TABLES],
    );
    const present = new Set<string>(res.rows.map((r: any) => String(r.tablename)));
    const missingTables = REQUIRED_NORMALIZED_TABLES.filter(t => !present.has(t));
    return { ready: missingTables.length === 0, missingTables };
  }

  async seedDefaultPlatformAccounts(): Promise<void> {
    await this.pool.query(
      `INSERT INTO financial_accounts (id, user_id, account_type, currency)
       SELECT $1, NULL, $2, 'USD'
       WHERE NOT EXISTS (
         SELECT 1 FROM financial_accounts WHERE user_id IS NULL AND account_type = $2
       )`,
      [uuidv4(), LedgerAccountType.PLATFORM_REVENUE],
    );
  }

  async generateAppId(): Promise<string> {
    const res = await this.pool.query(`SELECT nextval('qorvyntara_app_seq') AS seq`);
    const seq = Number(res.rows[0]?.seq || 1);
    return `APP-${String(seq).padStart(6, '0')}`;
  }

  async generateAdUnitId(): Promise<string> {
    const res = await this.pool.query(`SELECT nextval('qorvyntara_ad_unit_seq') AS seq`);
    const seq = Number(res.rows[0]?.seq || 1);
    return `AU-${String(seq).padStart(6, '0')}`;
  }

  // --------------------------------------------------------------------------
  // USERS & API KEYS
  // --------------------------------------------------------------------------
  async createUser(
    input: Omit<UserRecord, 'id' | 'createdAt' | 'updatedAt' | 'failedLoginAttempts' | 'isActive'> & { id?: string },
  ): Promise<UserRecord> {
    return this.withTransaction(async client => {
      const id = input.id || uuidv4();
      const res = await client.query(
        `INSERT INTO users (
          id, email, password_hash, full_name, company_name, website_url,
          country, role, verification_status, mfa_enabled, is_active, failed_login_attempts
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE,0)
        RETURNING *`,
        [
          id,
          input.email.trim().toLowerCase(),
          input.passwordHash,
          input.fullName,
          input.companyName ?? null,
          input.websiteUrl ?? null,
          input.country,
          input.role,
          input.verificationStatus,
          input.mfaEnabled,
        ],
      );

      const accountType =
        input.role === UserRole.ADVERTISER
          ? LedgerAccountType.ADVERTISER
          : LedgerAccountType.PUBLISHER;

      await client.query(
        `INSERT INTO financial_accounts (id, user_id, account_type, currency)
         VALUES ($1, $2, $3, 'USD')
         ON CONFLICT (user_id, account_type) DO NOTHING`,
        [uuidv4(), id, accountType],
      );

      return this.mapUser(res.rows[0]);
    });
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const res = await this.pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const res = await this.pool.query(
      'SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [email.trim()],
    );
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async updateUser(id: string, updates: Partial<UserRecord>): Promise<UserRecord | null> {
    const fields: string[] = [];
    const values: any[] = [];
    const map: Array<[keyof UserRecord, string]> = [
      ['email', 'email'],
      ['passwordHash', 'password_hash'],
      ['fullName', 'full_name'],
      ['companyName', 'company_name'],
      ['websiteUrl', 'website_url'],
      ['country', 'country'],
      ['role', 'role'],
      ['verificationStatus', 'verification_status'],
      ['mfaEnabled', 'mfa_enabled'],
      ['mfaSecret', 'mfa_secret'],
      ['mfaBackupCodes', 'mfa_backup_codes'],
      ['isActive', 'is_active'],
      ['failedLoginAttempts', 'failed_login_attempts'],
      ['lockoutUntil', 'lockout_until'],
    ];

    for (const [prop, col] of map) {
      if (updates[prop] !== undefined) {
        values.push(updates[prop]);
        fields.push(`${col} = $${values.length}`);
      }
    }
    if (fields.length === 0) return this.findUserById(id);

    values.push(id);
    const res = await this.pool.query(
      `UPDATE users SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING *`,
      values,
    );
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async listUsers(role?: UserRole, verificationStatus?: VerificationStatus): Promise<UserRecord[]> {
    const conditions: string[] = [];
    const values: any[] = [];
    if (role) {
      values.push(role);
      conditions.push(`role = $${values.length}`);
    }
    if (verificationStatus) {
      values.push(verificationStatus);
      conditions.push(`verification_status = $${values.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.pool.query(`SELECT * FROM users ${where} ORDER BY created_at DESC`, values);
    return res.rows.map((r: any) => this.mapUser(r));
  }

  async createApiKey(record: Omit<ApiKeyRecord, 'id' | 'createdAt' | 'isActive'>): Promise<ApiKeyRecord> {
    const res = await this.pool.query(
      `INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, permissions, is_active, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7)
       RETURNING *`,
      [
        uuidv4(),
        record.userId,
        record.name,
        record.keyPrefix,
        record.keyHash,
        record.permissions,
        record.expiresAt ?? null,
      ],
    );
    return this.mapApiKey(res.rows[0]);
  }

  async findApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null> {
    const res = await this.pool.query(
      'SELECT * FROM api_keys WHERE key_hash = $1 AND is_active = TRUE LIMIT 1',
      [keyHash],
    );
    return res.rows[0] ? this.mapApiKey(res.rows[0]) : null;
  }

  async markApiKeyUsed(id: string): Promise<void> {
    await this.pool.query('UPDATE api_keys SET last_used_at = NOW() WHERE id = $1 AND is_active = TRUE', [id]);
  }

  async listApiKeysByUser(userId: string): Promise<ApiKeyRecord[]> {
    const res = await this.pool.query(
      'SELECT * FROM api_keys WHERE user_id = $1 AND is_active = TRUE ORDER BY created_at DESC',
      [userId],
    );
    return res.rows.map((r: any) => this.mapApiKey(r));
  }

  async revokeApiKey(id: string, userId: string): Promise<boolean> {
    const res = await this.pool.query(
      'UPDATE api_keys SET is_active = FALSE WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, userId],
    );
    return res.rows.length > 0;
  }

  // --------------------------------------------------------------------------
  // INVENTORY (APPS & AD UNITS)
  // --------------------------------------------------------------------------
  async createApp(
    data: Omit<AppRecord, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'testModeEnabled'> & { id?: string },
  ): Promise<AppRecord> {
    const id = data.id || uuidv4();
    const res = await this.pool.query(
      `INSERT INTO apps (id, publisher_id, name, bundle_id, platform, store_url, is_sideloaded, test_mode_enabled, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,$8)
       RETURNING *`,
      [
        id,
        data.publisherId,
        data.name,
        data.bundleId,
        data.platform,
        data.storeUrl ?? null,
        data.isSideloaded,
        AppStatus.PENDING,
      ],
    );
    return this.mapApp(res.rows[0]);
  }

  async findAppById(id: string): Promise<AppRecord | null> {
    const res = await this.pool.query('SELECT * FROM apps WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? this.mapApp(res.rows[0]) : null;
  }

  async listAppsByPublisher(publisherId: string): Promise<AppRecord[]> {
    const res = await this.pool.query('SELECT * FROM apps WHERE publisher_id = $1 ORDER BY created_at DESC', [publisherId]);
    return res.rows.map((r: any) => this.mapApp(r));
  }

  async listAllApps(status?: AppStatus): Promise<AppRecord[]> {
    const res = status
      ? await this.pool.query('SELECT * FROM apps WHERE status = $1 ORDER BY created_at DESC', [status])
      : await this.pool.query('SELECT * FROM apps ORDER BY created_at DESC');
    return res.rows.map((r: any) => this.mapApp(r));
  }

  async updateAppStatus(id: string, status: AppStatus, rejectionReason?: string): Promise<AppRecord | null> {
    const res = await this.pool.query(
      `UPDATE apps
       SET status = $1,
           test_mode_enabled = CASE WHEN $1 = 'APPROVED' THEN FALSE ELSE test_mode_enabled END,
           rejection_reason = COALESCE($2, rejection_reason),
           updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [status, rejectionReason ?? null, id],
    );
    return res.rows[0] ? this.mapApp(res.rows[0]) : null;
  }

  async createAdUnit(data: Omit<AdUnitRecord, 'id' | 'createdAt' | 'updatedAt' | 'isActive'>): Promise<AdUnitRecord> {
    const res = await this.pool.query(
      `INSERT INTO ad_units (
        id, app_id, publisher_id, name, format, floor_cpm, floor_cpc,
        refresh_interval_seconds, reward_amount, reward_item, is_active
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE)
      RETURNING *`,
      [
        uuidv4(),
        data.appId,
        data.publisherId,
        data.name,
        data.format,
        Number(data.floorCpm.toFixed(4)),
        data.floorCpc ?? 0.05,
        data.refreshIntervalSeconds ?? 30,
        data.rewardAmount ?? 1,
        data.rewardItem ?? 'Reward',
      ],
    );
    return this.mapAdUnit(res.rows[0]);
  }

  async findAdUnitById(id: string): Promise<AdUnitRecord | null> {
    const res = await this.pool.query('SELECT * FROM ad_units WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? this.mapAdUnit(res.rows[0]) : null;
  }

  async listAdUnitsByApp(appId: string): Promise<AdUnitRecord[]> {
    const res = await this.pool.query('SELECT * FROM ad_units WHERE app_id = $1 ORDER BY created_at DESC', [appId]);
    return res.rows.map((r: any) => this.mapAdUnit(r));
  }

  async listAdUnitsByPublisher(publisherId: string): Promise<AdUnitRecord[]> {
    const res = await this.pool.query('SELECT * FROM ad_units WHERE publisher_id = $1 ORDER BY created_at DESC', [publisherId]);
    return res.rows.map((r: any) => this.mapAdUnit(r));
  }

  // --------------------------------------------------------------------------
  // CAMPAIGNS & CREATIVES
  // --------------------------------------------------------------------------
  async createCampaign(
    data: Omit<CampaignRecord, 'id' | 'createdAt' | 'updatedAt' | 'spentTotal' | 'spentToday' | 'status'>,
  ): Promise<CampaignRecord> {
    return this.withTransaction(async client => {
      const campId = uuidv4();
      const campRes = await client.query(
        `INSERT INTO campaigns (
          id, advertiser_id, name, format, pricing_model, bid_amount, daily_budget,
          total_budget, spent_total, spent_today, status, pacing, targeting, frequency_cap,
          start_date, end_date
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,0,$9,$10,$11,$12,$13,$14)
        RETURNING *`,
        [
          campId,
          data.advertiserId,
          data.name,
          data.format,
          data.pricingModel,
          data.bidAmount,
          data.dailyBudget,
          data.totalBudget,
          CampaignStatus.PENDING_APPROVAL,
          data.pacing,
          JSON.stringify(data.targeting || {}),
          data.frequencyCap ? JSON.stringify(data.frequencyCap) : null,
          data.startDate,
          data.endDate ?? null,
        ],
      );

      let creative: CreativeRecord | undefined;
      if (data.creative) {
        const c = data.creative;
        const creRes = await client.query(
          `INSERT INTO creatives (
            id, campaign_id, title, description, asset_url, companion_url,
            video_duration, call_to_action, landing_url, width, height, mime_type, status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
          RETURNING *`,
          [
            c.id || uuidv4(),
            campId,
            c.title,
            c.description ?? null,
            c.assetUrl,
            c.companionUrl ?? null,
            c.videoDuration ?? null,
            c.callToAction || 'Install',
            c.landingUrl,
            c.width ?? null,
            c.height ?? null,
            c.mimeType,
            c.status || CreativeStatus.PENDING_REVIEW,
          ],
        );
        creative = this.mapCreative(creRes.rows[0]);
      }

      return this.mapCampaign(campRes.rows[0], creative);
    });
  }

  async findCampaignById(id: string): Promise<CampaignRecord | null> {
    const res = await this.pool.query('SELECT * FROM campaigns WHERE id = $1 LIMIT 1', [id]);
    if (!res.rows[0]) return null;
    const creRes = await this.pool.query('SELECT * FROM creatives WHERE campaign_id = $1 LIMIT 1', [id]);
    const creative = creRes.rows[0] ? this.mapCreative(creRes.rows[0]) : undefined;
    return this.mapCampaign(res.rows[0], creative);
  }

  async listCampaignsByAdvertiser(advertiserId: string): Promise<CampaignRecord[]> {
    const res = await this.pool.query(
      'SELECT * FROM campaigns WHERE advertiser_id = $1 ORDER BY created_at DESC',
      [advertiserId],
    );
    return this.attachCreatives(res.rows);
  }

  async listActiveCampaigns(format?: AdFormat): Promise<CampaignRecord[]> {
    const res = format
      ? await this.pool.query(
          `SELECT * FROM campaigns WHERE status = $1 AND format = $2 ORDER BY bid_amount DESC`,
          [CampaignStatus.ACTIVE, format],
        )
      : await this.pool.query(`SELECT * FROM campaigns WHERE status = $1 ORDER BY bid_amount DESC`, [
          CampaignStatus.ACTIVE,
        ]);
    return this.attachCreatives(res.rows);
  }

  async listAllCampaigns(status?: CampaignStatus): Promise<CampaignRecord[]> {
    const res = status
      ? await this.pool.query('SELECT * FROM campaigns WHERE status = $1 ORDER BY created_at DESC', [status])
      : await this.pool.query('SELECT * FROM campaigns ORDER BY created_at DESC');
    return this.attachCreatives(res.rows);
  }

  async updateCampaign(id: string, updates: Partial<CampaignRecord>): Promise<CampaignRecord | null> {
    return this.withTransaction(async client => {
      const fields: string[] = [];
      const values: any[] = [];
      const map: Array<[keyof CampaignRecord, string, (v: any) => any]> = [
        ['name', 'name', v => v],
        ['status', 'status', v => v],
        ['bidAmount', 'bid_amount', v => v],
        ['dailyBudget', 'daily_budget', v => v],
        ['totalBudget', 'total_budget', v => v],
        ['spentTotal', 'spent_total', v => v],
        ['spentToday', 'spent_today', v => v],
        ['pacing', 'pacing', v => v],
        ['targeting', 'targeting', v => JSON.stringify(v)],
        ['frequencyCap', 'frequency_cap', v => (v ? JSON.stringify(v) : null)],
      ];

      for (const [prop, col, transform] of map) {
        if (updates[prop] !== undefined) {
          values.push(transform(updates[prop]));
          fields.push(`${col} = $${values.length}`);
        }
      }

      if (fields.length > 0) {
        values.push(id);
        await client.query(
          `UPDATE campaigns SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${values.length}`,
          values,
        );
      }

      if (updates.creative) {
        const c = updates.creative;
        await client.query(
          `UPDATE creatives
           SET status = COALESCE($1, status),
               rejection_reason = COALESCE($2, rejection_reason),
               updated_at = NOW()
           WHERE id = $3 AND campaign_id = $4`,
          [c.status ?? null, c.rejectionReason ?? null, c.id, id],
        );
      }

      const campRes = await client.query('SELECT * FROM campaigns WHERE id = $1 LIMIT 1', [id]);
      if (!campRes.rows[0]) return null;
      const creRes = await client.query('SELECT * FROM creatives WHERE campaign_id = $1 LIMIT 1', [id]);
      return this.mapCampaign(campRes.rows[0], creRes.rows[0] ? this.mapCreative(creRes.rows[0]) : undefined);
    });
  }

  async recordCampaignSpend(campaignId: string, amount: number): Promise<void> {
    await this.pool.query(
      `UPDATE campaigns
       SET spent_total = ROUND((spent_total + $1)::numeric, 4),
           spent_today = ROUND((spent_today + $1)::numeric, 4),
           status = CASE WHEN spent_total + $1 >= total_budget THEN 'COMPLETED'::campaign_status ELSE status END,
           updated_at = NOW()
       WHERE id = $2`,
      [amount, campaignId],
    );
  }

  async countRecentCampaignImpressions(campaignId: string, ipHash: string, since: Date): Promise<number> {
    const res = await this.pool.query(
      `SELECT COUNT(*)::int AS cnt
       FROM ad_events
       WHERE campaign_id = $1 AND ip_hash = $2
         AND event_type = $3 AND is_valid = TRUE AND is_test_mode = FALSE
         AND created_at >= $4`,
      [campaignId, ipHash, TrackingEventType.AD_IMPRESSION, since.toISOString()],
    );
    return Number(res.rows[0]?.cnt || 0);
  }

  async getFormatEventHistory(format: AdFormat): Promise<{ impressions: number; clicks: number; rewardedViews: number }> {
    const res = await this.pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE e.event_type = 'ad_impression')::int AS impressions,
         COUNT(*) FILTER (WHERE e.event_type = 'ad_click')::int AS clicks,
         COUNT(*) FILTER (WHERE e.event_type = 'ad_reward')::int AS rewarded_views
       FROM ad_events e
       INNER JOIN campaigns c ON c.id = e.campaign_id
       WHERE c.format = $1 AND e.is_valid = TRUE AND e.is_test_mode = FALSE`,
      [format],
    );
    const row = res.rows[0] || {};
    return {
      impressions: Number(row.impressions || 0),
      clicks: Number(row.clicks || 0),
      rewardedViews: Number(row.rewarded_views || 0),
    };
  }

  // --------------------------------------------------------------------------
  // AD EVENTS & NONCE REPLAY PROTECTION
  // --------------------------------------------------------------------------
  async recordAdEvent(event: Omit<AdEventRecord, 'id' | 'createdAt'>): Promise<AdEventRecord> {
    const res = await this.pool.query(
      `INSERT INTO ad_events (
        id, ad_id, event_type, app_id, ad_unit_id, campaign_id, creative_id,
        publisher_id, advertiser_id, ip_hash, country, clearing_price,
        publisher_share, platform_fee, is_valid, is_test_mode, fraud_score, nonce
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
      RETURNING *`,
      [
        uuidv4(),
        event.adId,
        event.eventType,
        event.appId ?? null,
        event.adUnitId ?? null,
        event.campaignId ?? null,
        event.creativeId ?? null,
        event.publisherId ?? null,
        event.advertiserId ?? null,
        event.ipHash,
        event.country ?? null,
        event.clearingPrice,
        event.publisherShare,
        event.platformFee,
        event.isValid,
        event.isTestMode,
        event.fraudScore,
        event.nonce,
      ],
    );
    return this.mapAdEvent(res.rows[0]);
  }

  async isNonceSeen(nonce: string, eventType: TrackingEventType): Promise<boolean> {
    const res = await this.pool.query(
      'SELECT 1 FROM ad_events WHERE nonce = $1 AND event_type = $2 LIMIT 1',
      [nonce, eventType],
    );
    return res.rows.length > 0;
  }

  async findAdEventByNonce(nonce: string, eventType: TrackingEventType): Promise<AdEventRecord | null> {
    const res = await this.pool.query(
      'SELECT * FROM ad_events WHERE nonce = $1 AND event_type = $2 LIMIT 1',
      [nonce, eventType],
    );
    return res.rows[0] ? this.mapAdEvent(res.rows[0]) : null;
  }

  async listAdEventsByPublisher(publisherId: string, limit: number = 100): Promise<AdEventRecord[]> {
    const res = await this.pool.query(
      'SELECT * FROM ad_events WHERE publisher_id = $1 ORDER BY created_at DESC LIMIT $2',
      [publisherId, limit],
    );
    return res.rows.map((r: any) => this.mapAdEvent(r));
  }

  async listAdEventsByAdvertiser(advertiserId: string, limit: number = 100): Promise<AdEventRecord[]> {
    const res = await this.pool.query(
      'SELECT * FROM ad_events WHERE advertiser_id = $1 ORDER BY created_at DESC LIMIT $2',
      [advertiserId, limit],
    );
    return res.rows.map((r: any) => this.mapAdEvent(r));
  }

  // --------------------------------------------------------------------------
  // TRANSACTIONAL MULTI-INSTANCE SETTLEMENT & LEDGER
  // --------------------------------------------------------------------------
  async settleAndRecordAdEvent(
    eventData: Omit<AdEventRecord, 'id' | 'createdAt'>,
    settlement: { totalCost: number; publisherRevShare: number; referenceType: string },
  ): Promise<AdEventRecord> {
    if (settlement.totalCost <= 0) {
      throw new BadRequestException('Settlement amount must be greater than zero.');
    }

    const publisherShare = Number((settlement.totalCost * settlement.publisherRevShare).toFixed(4));
    const platformCommission = Number((settlement.totalCost - publisherShare).toFixed(4));

    const result = await this.settlePaidAdEventTx({
      adId: eventData.adId,
      eventType: eventData.eventType,
      appId: eventData.appId!,
      adUnitId: eventData.adUnitId!,
      campaignId: eventData.campaignId!,
      creativeId: eventData.creativeId!,
      publisherId: eventData.publisherId!,
      advertiserId: eventData.advertiserId!,
      ipHash: eventData.ipHash,
      country: eventData.country,
      clearingPrice: settlement.totalCost,
      publisherShare,
      platformFee: platformCommission,
      nonce: eventData.nonce,
      isTestMode: eventData.isTestMode,
    }, settlement.referenceType);

    return result.event;
  }

  async settlePaidAdEventTx(
    input: PaidAdEventSettlementInput,
    referenceType: string = 'AD_EVENT',
  ): Promise<{ event: AdEventRecord; transactionId: string }> {
    return this.withTransaction(async client => {
      const campRes = await client.query(
        'SELECT id, total_budget, spent_total, status FROM campaigns WHERE id = $1 FOR UPDATE',
        [input.campaignId],
      );
      if (campRes.rows.length === 0) {
        throw new BadRequestException('Campaign not found');
      }
      const campaign = campRes.rows[0];
      const spentTotal = Number(campaign.spent_total);
      const totalBudget = Number(campaign.total_budget);
      if (campaign.status !== CampaignStatus.ACTIVE || spentTotal + input.clearingPrice > totalBudget) {
        throw new BadRequestException('Campaign budget exhausted or campaign inactive');
      }

      await client.query(
        `INSERT INTO financial_accounts (id, user_id, account_type)
         SELECT $1, NULL, $2
         WHERE NOT EXISTS (
           SELECT 1 FROM financial_accounts WHERE user_id IS NULL AND account_type = $2
         )`,
        [uuidv4(), LedgerAccountType.PLATFORM_REVENUE],
      );

      const advAccRes = await client.query(
        `SELECT * FROM financial_accounts WHERE user_id = $1 AND account_type = $2 FOR UPDATE`,
        [input.advertiserId, LedgerAccountType.ADVERTISER],
      );
      const pubAccRes = await client.query(
        `SELECT * FROM financial_accounts WHERE user_id = $1 AND account_type = $2 FOR UPDATE`,
        [input.publisherId, LedgerAccountType.PUBLISHER],
      );
      const platAccRes = await client.query(
        `SELECT * FROM financial_accounts WHERE user_id IS NULL AND account_type = $1 FOR UPDATE`,
        [LedgerAccountType.PLATFORM_REVENUE],
      );

      const advAcc = advAccRes.rows[0];
      const pubAcc = pubAccRes.rows[0];
      const platAcc = platAccRes.rows[0];
      if (!advAcc || !pubAcc || !platAcc) {
        throw new BadRequestException('Financial accounts are not available; this event cannot be billed.');
      }

      const advAvailable = Number(advAcc.available_balance);
      if (advAvailable < input.clearingPrice) {
        throw new BadRequestException(`Insufficient funds: available ${advAvailable}, required ${input.clearingPrice}`);
      }

      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [LEDGER_CHAIN_LOCK_KEY_1, LEDGER_CHAIN_LOCK_KEY_2]);
      const tailRes = await client.query(
        'SELECT entry_hash FROM ledger_entries ORDER BY created_at DESC, id DESC LIMIT 1',
      );
      let prevHash: string = tailRes.rows[0]?.entry_hash || GENESIS_HASH;

      const eventId = uuidv4();
      const transactionId = uuidv4();
      const nowIso = new Date().toISOString();

      const eventRes = await client.query(
        `INSERT INTO ad_events (
          id, ad_id, event_type, app_id, ad_unit_id, campaign_id, creative_id,
          publisher_id, advertiser_id, ip_hash, country, clearing_price,
          publisher_share, platform_fee, is_valid, is_test_mode, fraud_score, nonce, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,TRUE,$15,0,$16,$17)
        RETURNING *`,
        [
          eventId,
          input.adId,
          input.eventType,
          input.appId,
          input.adUnitId,
          input.campaignId,
          input.creativeId,
          input.publisherId,
          input.advertiserId,
          input.ipHash,
          input.country ?? null,
          input.clearingPrice,
          input.publisherShare,
          input.platformFee,
          input.isTestMode,
          input.nonce,
          nowIso,
        ],
      );

      await client.query(
        `UPDATE campaigns
         SET spent_total = ROUND((spent_total + $1)::numeric, 4),
             spent_today = ROUND((spent_today + $1)::numeric, 4),
             status = CASE WHEN spent_total + $1 >= total_budget THEN 'COMPLETED'::campaign_status ELSE status END,
             updated_at = NOW()
         WHERE id = $2`,
        [input.clearingPrice, input.campaignId],
      );

      const advBalanceAfter = Number((advAvailable - input.clearingPrice).toFixed(4));
      const pubBalanceAfter = Number((Number(pubAcc.available_balance) + input.publisherShare).toFixed(4));
      const platBalanceAfter = Number((Number(platAcc.available_balance) + input.platformFee).toFixed(4));

      await client.query(
        `UPDATE financial_accounts
         SET available_balance = $1, lifetime_spend = lifetime_spend + $2, updated_at = NOW()
         WHERE id = $3`,
        [advBalanceAfter, input.clearingPrice, advAcc.id],
      );
      await client.query(
        `UPDATE financial_accounts
         SET available_balance = $1, lifetime_earnings = lifetime_earnings + $2, updated_at = NOW()
         WHERE id = $3`,
        [pubBalanceAfter, input.publisherShare, pubAcc.id],
      );
      await client.query(
        `UPDATE financial_accounts
         SET available_balance = $1, lifetime_earnings = lifetime_earnings + $2, updated_at = NOW()
         WHERE id = $3`,
        [platBalanceAfter, input.platformFee, platAcc.id],
      );

      const entries = [
        {
          accountId: advAcc.id,
          accountType: LedgerAccountType.ADVERTISER,
          entryType: EntryType.DEBIT,
          amount: input.clearingPrice,
          balanceAfter: advBalanceAfter,
          description: `Delivery spend for campaign ${input.campaignId}`,
        },
        {
          accountId: pubAcc.id,
          accountType: LedgerAccountType.PUBLISHER,
          entryType: EntryType.CREDIT,
          amount: input.publisherShare,
          balanceAfter: pubBalanceAfter,
          description: `Publisher revenue share for ad unit ${input.adUnitId}`,
        },
        {
          accountId: platAcc.id,
          accountType: LedgerAccountType.PLATFORM_REVENUE,
          entryType: EntryType.CREDIT,
          amount: input.platformFee,
          balanceAfter: platBalanceAfter,
          description: 'Network platform commission',
        },
      ];

      for (const item of entries) {
        const entryHash = CryptoUtil.computeLedgerHash(
          prevHash,
          transactionId,
          item.accountId,
          item.amount,
          item.entryType,
          input.adId,
          nowIso,
        );
        await client.query(
          `INSERT INTO ledger_entries (
            id, transaction_id, account_id, account_type, entry_type, amount,
            currency, balance_after, reference_id, reference_type, description,
            previous_hash, entry_hash, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,'USD',$7,$8,$9,$10,$11,$12,$13)`,
          [
            uuidv4(),
            transactionId,
            item.accountId,
            item.accountType,
            item.entryType,
            item.amount,
            item.balanceAfter,
            input.adId,
            referenceType,
            item.description,
            prevHash,
            entryHash,
            nowIso,
          ],
        );
        prevHash = entryHash;
      }

      return { event: this.mapAdEvent(eventRes.rows[0]), transactionId };
    });
  }

  async getFinancialAccount(userId: string, accountType: LedgerAccountType): Promise<FinancialAccount | null> {
    const res = await this.pool.query(
      'SELECT * FROM financial_accounts WHERE user_id = $1 AND account_type = $2 LIMIT 1',
      [userId, accountType],
    );
    return res.rows[0] ? this.mapFinancialAccount(res.rows[0]) : null;
  }

  async getPlatformRevenueAccount(): Promise<FinancialAccount> {
    const res = await this.pool.query(
      'SELECT * FROM financial_accounts WHERE user_id IS NULL AND account_type = $1 LIMIT 1',
      [LedgerAccountType.PLATFORM_REVENUE],
    );
    if (!res.rows[0]) {
      throw new Error('Platform revenue account not initialized');
    }
    return this.mapFinancialAccount(res.rows[0]);
  }

  async appendLedgerEntry(params: {
    transactionId: string;
    accountId: string;
    accountType: LedgerAccountType;
    entryType: EntryType;
    amount: number;
    referenceId: string;
    referenceType: string;
    description: string;
  }): Promise<LedgerEntry> {
    return this.withTransaction(async client => {
      const accRes = await client.query('SELECT * FROM financial_accounts WHERE id = $1 FOR UPDATE', [params.accountId]);
      const acc = accRes.rows[0];
      if (!acc) throw new Error(`Account not found: ${params.accountId}`);

      let newBalance = Number(acc.available_balance);
      let lifetimeEarnings = Number(acc.lifetime_earnings);
      let lifetimeSpend = Number(acc.lifetime_spend);

      if (params.entryType === EntryType.CREDIT) {
        newBalance += params.amount;
        lifetimeEarnings += params.amount;
      } else {
        if (newBalance < params.amount && acc.account_type !== LedgerAccountType.PLATFORM_REVENUE) {
          throw new Error(`Insufficient funds: available ${newBalance}, required ${params.amount}`);
        }
        newBalance -= params.amount;
        lifetimeSpend += params.amount;
      }

      newBalance = Number(newBalance.toFixed(4));
      await client.query(
        `UPDATE financial_accounts
         SET available_balance = $1, lifetime_earnings = $2, lifetime_spend = $3, updated_at = NOW()
         WHERE id = $4`,
        [newBalance, lifetimeEarnings, lifetimeSpend, acc.id],
      );

      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [LEDGER_CHAIN_LOCK_KEY_1, LEDGER_CHAIN_LOCK_KEY_2]);
      const tailRes = await client.query(
        'SELECT entry_hash FROM ledger_entries ORDER BY created_at DESC, id DESC LIMIT 1',
      );
      const previousHash: string = tailRes.rows[0]?.entry_hash || GENESIS_HASH;
      const nowIso = new Date().toISOString();
      const entryHash = CryptoUtil.computeLedgerHash(
        previousHash,
        params.transactionId,
        params.accountId,
        params.amount,
        params.entryType,
        params.referenceId,
        nowIso,
      );

      const inserted = await client.query(
        `INSERT INTO ledger_entries (
          id, transaction_id, account_id, account_type, entry_type, amount,
          currency, balance_after, reference_id, reference_type, description,
          previous_hash, entry_hash, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        RETURNING *`,
        [
          uuidv4(),
          params.transactionId,
          params.accountId,
          params.accountType,
          params.entryType,
          Number(params.amount.toFixed(4)),
          acc.currency,
          newBalance,
          params.referenceId,
          params.referenceType,
          params.description,
          previousHash,
          entryHash,
          nowIso,
        ],
      );
      return this.mapLedgerEntry(inserted.rows[0]);
    });
  }

  async listLedgerEntries(accountId?: string, limit: number = 100): Promise<LedgerEntry[]> {
    const res = accountId
      ? await this.pool.query(
          'SELECT * FROM ledger_entries WHERE account_id = $1 ORDER BY created_at DESC LIMIT $2',
          [accountId, limit],
        )
      : await this.pool.query('SELECT * FROM ledger_entries ORDER BY created_at DESC LIMIT $1', [limit]);
    return res.rows.map((r: any) => this.mapLedgerEntry(r));
  }

  async verifyLedgerIntegrity(): Promise<{ valid: boolean; inspectedCount: number; brokenIndex?: number }> {
    const res = await this.pool.query('SELECT * FROM ledger_entries ORDER BY created_at ASC, id ASC');
    let prevHash = GENESIS_HASH;
    for (let i = 0; i < res.rows.length; i++) {
      const entry = this.mapLedgerEntry(res.rows[i]);
      if (entry.previousHash !== prevHash) {
        return { valid: false, inspectedCount: i, brokenIndex: i };
      }
      const calculated = CryptoUtil.computeLedgerHash(
        entry.previousHash,
        entry.transactionId,
        entry.accountId,
        entry.amount,
        entry.entryType,
        entry.referenceId,
        entry.createdAt,
      );
      if (entry.entryHash !== calculated) {
        return { valid: false, inspectedCount: i, brokenIndex: i };
      }
      prevHash = entry.entryHash;
    }
    return { valid: true, inspectedCount: res.rows.length };
  }

  // --------------------------------------------------------------------------
  // PAYOUTS (RESERVE / REJECT ONLY — NO PAYMENT SETTLEMENT)
  // --------------------------------------------------------------------------
  async createPayout(data: Omit<PayoutRecord, 'id' | 'requestedAt' | 'status'>): Promise<PayoutRecord> {
    const res = await this.pool.query(
      `INSERT INTO payout_requests (id, publisher_id, amount, currency, method, details, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [uuidv4(), data.publisherId, data.amount, data.currency || 'USD', data.method, JSON.stringify(data.details || {}), PayoutStatus.PENDING],
    );
    return this.mapPayout(res.rows[0]);
  }

  async reservePayoutTx(input: {
    publisherId: string;
    amount: number;
    method: string;
    details: Record<string, any>;
    minimumThreshold?: number;
  }): Promise<PayoutRecord> {
    return this.withTransaction(async client => {
      if (input.minimumThreshold !== undefined && input.amount < input.minimumThreshold) {
        throw new BadRequestException(`Minimum payout threshold is $${input.minimumThreshold}`);
      }
      const accRes = await client.query(
        'SELECT * FROM financial_accounts WHERE user_id = $1 AND account_type = $2 FOR UPDATE',
        [input.publisherId, LedgerAccountType.PUBLISHER],
      );
      const acc = accRes.rows[0];
      if (!acc || Number(acc.available_balance) < input.amount) {
        throw new BadRequestException(`Insufficient finalized balance. Available: $${acc?.available_balance || 0}`);
      }

      await client.query(
        `UPDATE financial_accounts
         SET available_balance = ROUND((available_balance - $1)::numeric, 4),
             pending_balance = ROUND((pending_balance + $1)::numeric, 4),
             updated_at = NOW()
         WHERE id = $2`,
        [input.amount, acc.id],
      );

      const payoutRes = await client.query(
        `INSERT INTO payout_requests (id, publisher_id, amount, currency, method, details, status)
         VALUES ($1,$2,$3,'USD',$4,$5,$6)
         RETURNING *`,
        [uuidv4(), input.publisherId, input.amount, input.method, JSON.stringify(input.details || {}), PayoutStatus.PENDING],
      );
      return this.mapPayout(payoutRes.rows[0]);
    });
  }

  async rejectPayoutTx(payoutId: string, reason: string): Promise<PayoutRecord | null> {
    return this.withTransaction(async client => {
      const payoutRes = await client.query('SELECT * FROM payout_requests WHERE id = $1 FOR UPDATE', [payoutId]);
      const payout = payoutRes.rows[0];
      if (!payout) return null;
      if (payout.status !== PayoutStatus.PENDING) {
        throw new BadRequestException(`Payout is already ${payout.status}`);
      }

      await client.query(
        `UPDATE financial_accounts
         SET available_balance = ROUND((available_balance + $1)::numeric, 4),
             pending_balance = GREATEST(0, ROUND((pending_balance - $1)::numeric, 4)),
             updated_at = NOW()
         WHERE user_id = $2 AND account_type = $3`,
        [Number(payout.amount), payout.publisher_id, LedgerAccountType.PUBLISHER],
      );

      const updated = await client.query(
        `UPDATE payout_requests
         SET status = $1, rejection_reason = $2, processed_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [PayoutStatus.REJECTED, reason, payoutId],
      );
      return this.mapPayout(updated.rows[0]);
    });
  }

  async listPayoutsByPublisher(publisherId: string): Promise<PayoutRecord[]> {
    const res = await this.pool.query(
      'SELECT * FROM payout_requests WHERE publisher_id = $1 ORDER BY requested_at DESC',
      [publisherId],
    );
    return res.rows.map((r: any) => this.mapPayout(r));
  }

  async listAllPayouts(status?: PayoutStatus): Promise<PayoutRecord[]> {
    const res = status
      ? await this.pool.query('SELECT * FROM payout_requests WHERE status = $1 ORDER BY requested_at DESC', [status])
      : await this.pool.query('SELECT * FROM payout_requests ORDER BY requested_at DESC');
    return res.rows.map((r: any) => this.mapPayout(r));
  }

  async updatePayoutStatus(
    id: string,
    status: PayoutStatus,
    rejectionReason?: string,
    transactionRef?: string,
  ): Promise<PayoutRecord | null> {
    const res = await this.pool.query(
      `UPDATE payout_requests
       SET status = $1,
           rejection_reason = COALESCE($2, rejection_reason),
           transaction_ref = COALESCE($3, transaction_ref),
           processed_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [status, rejectionReason ?? null, transactionRef ?? null, id],
    );
    return res.rows[0] ? this.mapPayout(res.rows[0]) : null;
  }

  // --------------------------------------------------------------------------
  // FRAUD, PRIVACY, AUDIT & METRICS
  // --------------------------------------------------------------------------
  async recordFraudAlert(alert: {
    rule: string;
    riskLevel: string;
    publisherId?: string;
    advertiserId?: string;
    appId?: string;
    adUnitId?: string;
    ipAddress?: string;
    details: Record<string, any>;
    actionTaken?: string;
  }) {
    const res = await this.pool.query(
      `INSERT INTO fraud_alerts (
        id, rule, risk_level, publisher_id, advertiser_id, app_id, ad_unit_id,
        ip_address, details, is_resolved, action_taken
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,FALSE,$10)
      RETURNING *`,
      [
        uuidv4(),
        alert.rule,
        alert.riskLevel,
        alert.publisherId ?? null,
        alert.advertiserId ?? null,
        alert.appId ?? null,
        alert.adUnitId ?? null,
        alert.ipAddress ?? null,
        JSON.stringify(alert.details || {}),
        alert.actionTaken ?? null,
      ],
    );
    const row = res.rows[0];
    return {
      id: row.id,
      rule: row.rule,
      riskLevel: row.risk_level,
      publisherId: row.publisher_id ?? undefined,
      advertiserId: row.advertiser_id ?? undefined,
      appId: row.app_id ?? undefined,
      adUnitId: row.ad_unit_id ?? undefined,
      ipAddress: row.ip_address ?? undefined,
      details: row.details || {},
      isResolved: Boolean(row.is_resolved),
      actionTaken: row.action_taken ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async listFraudAlerts(): Promise<any[]> {
    const res = await this.pool.query('SELECT * FROM fraud_alerts ORDER BY created_at DESC LIMIT 200');
    return res.rows.map((row: any) => ({
      id: row.id,
      rule: row.rule,
      riskLevel: row.risk_level,
      publisherId: row.publisher_id ?? undefined,
      advertiserId: row.advertiser_id ?? undefined,
      appId: row.app_id ?? undefined,
      adUnitId: row.ad_unit_id ?? undefined,
      ipAddress: row.ip_address ?? undefined,
      details: row.details || {},
      isResolved: Boolean(row.is_resolved),
      actionTaken: row.action_taken ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  async createPrivacyRequest(email: string, reason?: string): Promise<PrivacyRequestRecord> {
    const res = await this.pool.query(
      `INSERT INTO privacy_requests (id, email, reason, status) VALUES ($1,$2,$3,'PENDING') RETURNING *`,
      [uuidv4(), email.trim().toLowerCase(), reason?.trim() || null],
    );
    return this.mapPrivacyRequest(res.rows[0]);
  }

  async listPrivacyRequests(status?: PrivacyRequestRecord['status']): Promise<PrivacyRequestRecord[]> {
    const res = status
      ? await this.pool.query('SELECT * FROM privacy_requests WHERE status = $1 ORDER BY created_at DESC', [status])
      : await this.pool.query('SELECT * FROM privacy_requests ORDER BY created_at DESC');
    return res.rows.map((r: any) => this.mapPrivacyRequest(r));
  }

  async completePrivacyRequestTx(requestId: string): Promise<PrivacyRequestRecord | null> {
    return this.withTransaction(async client => {
      const reqRes = await client.query('SELECT * FROM privacy_requests WHERE id = $1 FOR UPDATE', [requestId]);
      const req = reqRes.rows[0];
      if (!req) return null;
      if (req.status !== 'PENDING') {
        throw new BadRequestException(`Privacy request is already ${req.status}`);
      }

      const userRes = await client.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1) FOR UPDATE', [req.email]);
      if (userRes.rows[0]) {
        const userId = userRes.rows[0].id;
        await client.query(
          `UPDATE users
           SET email = $1, full_name = 'Deleted User', company_name = NULL, website_url = NULL,
               password_hash = $2, mfa_enabled = FALSE, mfa_secret = NULL,
               mfa_backup_codes = NULL, is_active = FALSE, updated_at = NOW()
           WHERE id = $3`,
          [`deleted+${userId}@redacted.invalid`, uuidv4(), userId],
        );
        await client.query('UPDATE api_keys SET is_active = FALSE WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM advertiser_profiles WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM publisher_profiles WHERE user_id = $1', [userId]);
        await client.query('DELETE FROM websites WHERE publisher_id = $1', [userId]);
      }

      const updated = await client.query(
        `UPDATE privacy_requests SET status = 'COMPLETED', completed_at = NOW() WHERE id = $1 RETURNING *`,
        [requestId],
      );
      return this.mapPrivacyRequest(updated.rows[0]);
    });
  }

  async exportUserData(userId: string): Promise<Record<string, unknown> | null> {
    const user = await this.findUserById(userId);
    if (!user) return null;
    const [apps, campaigns, adEvents, payouts, privacyRes] = await Promise.all([
      this.listAppsByPublisher(userId),
      this.listCampaignsByAdvertiser(userId),
      this.pool.query('SELECT * FROM ad_events WHERE publisher_id = $1 OR advertiser_id = $1 ORDER BY created_at DESC', [userId]),
      this.listPayoutsByPublisher(userId),
      this.pool.query('SELECT * FROM privacy_requests WHERE LOWER(email) = LOWER($1) ORDER BY created_at DESC', [user.email]),
    ]);
    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        companyName: user.companyName,
        websiteUrl: user.websiteUrl,
        country: user.country,
        role: user.role,
        verificationStatus: user.verificationStatus,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      apps,
      campaigns,
      adEvents: adEvents.rows.map((r: any) => this.mapAdEvent(r)),
      payouts,
      privacyRequests: privacyRes.rows.map((r: any) => this.mapPrivacyRequest(r)),
    };
  }

  async getOperationalCounts() {
    const res = await this.pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM users) AS users,
        (SELECT COUNT(*)::int FROM apps) AS apps,
        (SELECT COUNT(*)::int FROM campaigns WHERE status = 'ACTIVE') AS active_campaigns,
        (SELECT COUNT(*)::int FROM ad_events) AS ad_events,
        (SELECT COUNT(*)::int FROM fraud_alerts) AS fraud_alerts,
        (SELECT COUNT(*)::int FROM ledger_entries) AS ledger_entries
    `);
    const row = res.rows[0] || {};
    return {
      users: Number(row.users || 0),
      apps: Number(row.apps || 0),
      activeCampaigns: Number(row.active_campaigns || 0),
      adEvents: Number(row.ad_events || 0),
      fraudAlerts: Number(row.fraud_alerts || 0),
      ledgerEntries: Number(row.ledger_entries || 0),
    };
  }

  async logAuditEvent(params: {
    actorId?: string;
    actorEmail?: string;
    action: string;
    resourceType: string;
    resourceId: string;
    ipAddress?: string;
    userAgent?: string;
    changes?: Record<string, any>;
  }) {
    const res = await this.pool.query(
      `INSERT INTO audit_logs (id, actor_id, actor_email, action, resource_type, resource_id, ip_address, user_agent, changes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [
        uuidv4(),
        params.actorId ?? null,
        params.actorEmail ?? null,
        params.action,
        params.resourceType,
        params.resourceId,
        params.ipAddress ?? null,
        params.userAgent ?? null,
        params.changes ? JSON.stringify(params.changes) : null,
      ],
    );
    const row = res.rows[0];
    return {
      id: row.id,
      actorId: row.actor_id ?? undefined,
      actorEmail: row.actor_email ?? undefined,
      action: row.action,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      ipAddress: row.ip_address ?? undefined,
      userAgent: row.user_agent ?? undefined,
      changes: row.changes ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async listAuditLogs(limit: number = 100): Promise<any[]> {
    const res = await this.pool.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT $1', [limit]);
    return res.rows.map((row: any) => ({
      id: row.id,
      actorId: row.actor_id ?? undefined,
      actorEmail: row.actor_email ?? undefined,
      action: row.action,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      ipAddress: row.ip_address ?? undefined,
      userAgent: row.user_agent ?? undefined,
      changes: row.changes ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  // --------------------------------------------------------------------------
  // PHASE 2: PROFILES, WEBSITES & VERIFICATION EVENTS
  // --------------------------------------------------------------------------
  async createAdvertiserProfile(
    data: Omit<AdvertiserProfileRecord, 'id' | 'createdAt' | 'updatedAt' | 'verificationStatus'>,
  ): Promise<AdvertiserProfileRecord> {
    const res = await this.pool.query(
      `INSERT INTO advertiser_profiles (
        id, user_id, company_name, company_website, business_type, tax_id,
        billing_address, contact_email, contact_phone, verification_status, verification_documents
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      RETURNING *`,
      [
        uuidv4(),
        data.userId,
        data.companyName,
        data.companyWebsite,
        data.businessType,
        data.taxId ?? null,
        JSON.stringify(data.billingAddress || {}),
        data.contactEmail,
        data.contactPhone ?? null,
        AdvertiserVerificationStatus.PENDING,
        JSON.stringify(data.verificationDocuments || []),
      ],
    );
    return this.mapAdvertiserProfile(res.rows[0]);
  }

  async findAdvertiserProfileByUserId(userId: string): Promise<AdvertiserProfileRecord | null> {
    const res = await this.pool.query('SELECT * FROM advertiser_profiles WHERE user_id = $1 LIMIT 1', [userId]);
    return res.rows[0] ? this.mapAdvertiserProfile(res.rows[0]) : null;
  }

  async findAdvertiserProfileById(id: string): Promise<AdvertiserProfileRecord | null> {
    const res = await this.pool.query('SELECT * FROM advertiser_profiles WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? this.mapAdvertiserProfile(res.rows[0]) : null;
  }

  async listAdvertiserProfiles(status?: AdvertiserVerificationStatus): Promise<AdvertiserProfileRecord[]> {
    const res = status
      ? await this.pool.query('SELECT * FROM advertiser_profiles WHERE verification_status = $1 ORDER BY created_at DESC', [status])
      : await this.pool.query('SELECT * FROM advertiser_profiles ORDER BY created_at DESC');
    return res.rows.map((r: any) => this.mapAdvertiserProfile(r));
  }

  async updateAdvertiserProfile(
    id: string,
    updates: Partial<AdvertiserProfileRecord>,
  ): Promise<AdvertiserProfileRecord | null> {
    const fields: string[] = [];
    const values: any[] = [];
    const map: Array<[keyof AdvertiserProfileRecord, string, (v: any) => any]> = [
      ['companyName', 'company_name', v => v],
      ['companyWebsite', 'company_website', v => v],
      ['businessType', 'business_type', v => v],
      ['taxId', 'tax_id', v => v],
      ['billingAddress', 'billing_address', v => JSON.stringify(v)],
      ['contactEmail', 'contact_email', v => v],
      ['contactPhone', 'contact_phone', v => v],
      ['verificationStatus', 'verification_status', v => v],
      ['verificationDocuments', 'verification_documents', v => JSON.stringify(v)],
      ['reviewedBy', 'reviewed_by', v => v],
      ['reviewedAt', 'reviewed_at', v => v],
      ['rejectionReason', 'rejection_reason', v => v],
    ];
    for (const [prop, col, transform] of map) {
      if (updates[prop] !== undefined) {
        values.push(transform(updates[prop]));
        fields.push(`${col} = $${values.length}`);
      }
    }
    if (fields.length === 0) return this.findAdvertiserProfileById(id);
    values.push(id);
    const res = await this.pool.query(
      `UPDATE advertiser_profiles SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING *`,
      values,
    );
    return res.rows[0] ? this.mapAdvertiserProfile(res.rows[0]) : null;
  }

  async createPublisherProfile(
    data: Omit<PublisherProfileRecord, 'id' | 'createdAt' | 'updatedAt' | 'verificationStatus'>,
  ): Promise<PublisherProfileRecord> {
    const res = await this.pool.query(
      `INSERT INTO publisher_profiles (
        id, user_id, company_name, website, publisher_type, payout_method,
        payout_details, tax_id, contact_email, verification_status, verification_documents
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      RETURNING *`,
      [
        uuidv4(),
        data.userId,
        data.companyName ?? null,
        data.website ?? null,
        data.publisherType,
        data.payoutMethod ?? null,
        JSON.stringify(data.payoutDetails || {}),
        data.taxId ?? null,
        data.contactEmail,
        PublisherVerificationStatus.PENDING,
        JSON.stringify(data.verificationDocuments || []),
      ],
    );
    return this.mapPublisherProfile(res.rows[0]);
  }

  async findPublisherProfileByUserId(userId: string): Promise<PublisherProfileRecord | null> {
    const res = await this.pool.query('SELECT * FROM publisher_profiles WHERE user_id = $1 LIMIT 1', [userId]);
    return res.rows[0] ? this.mapPublisherProfile(res.rows[0]) : null;
  }

  async findPublisherProfileById(id: string): Promise<PublisherProfileRecord | null> {
    const res = await this.pool.query('SELECT * FROM publisher_profiles WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? this.mapPublisherProfile(res.rows[0]) : null;
  }

  async listPublisherProfiles(status?: PublisherVerificationStatus): Promise<PublisherProfileRecord[]> {
    const res = status
      ? await this.pool.query('SELECT * FROM publisher_profiles WHERE verification_status = $1 ORDER BY created_at DESC', [status])
      : await this.pool.query('SELECT * FROM publisher_profiles ORDER BY created_at DESC');
    return res.rows.map((r: any) => this.mapPublisherProfile(r));
  }

  async updatePublisherProfile(
    id: string,
    updates: Partial<PublisherProfileRecord>,
  ): Promise<PublisherProfileRecord | null> {
    const fields: string[] = [];
    const values: any[] = [];
    const map: Array<[keyof PublisherProfileRecord, string, (v: any) => any]> = [
      ['companyName', 'company_name', v => v],
      ['website', 'website', v => v],
      ['publisherType', 'publisher_type', v => v],
      ['payoutMethod', 'payout_method', v => v],
      ['payoutDetails', 'payout_details', v => JSON.stringify(v)],
      ['taxId', 'tax_id', v => v],
      ['contactEmail', 'contact_email', v => v],
      ['verificationStatus', 'verification_status', v => v],
      ['verificationDocuments', 'verification_documents', v => JSON.stringify(v)],
      ['reviewedBy', 'reviewed_by', v => v],
      ['reviewedAt', 'reviewed_at', v => v],
      ['rejectionReason', 'rejection_reason', v => v],
    ];
    for (const [prop, col, transform] of map) {
      if (updates[prop] !== undefined) {
        values.push(transform(updates[prop]));
        fields.push(`${col} = $${values.length}`);
      }
    }
    if (fields.length === 0) return this.findPublisherProfileById(id);
    values.push(id);
    const res = await this.pool.query(
      `UPDATE publisher_profiles SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING *`,
      values,
    );
    return res.rows[0] ? this.mapPublisherProfile(res.rows[0]) : null;
  }

  async createWebsite(
    data: Omit<WebsiteRecord, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'challengeVerified'>,
  ): Promise<WebsiteRecord> {
    const res = await this.pool.query(
      `INSERT INTO websites (
        id, publisher_id, app_id, domain, name, ownership_verification_method,
        challenge_token, challenge_verified, category_tags, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,FALSE,$8,'PENDING')
      RETURNING *`,
      [
        uuidv4(),
        data.publisherId,
        data.appId ?? null,
        data.domain.toLowerCase(),
        data.name,
        data.ownershipVerificationMethod,
        data.challengeToken,
        data.categoryTags ?? null,
      ],
    );
    return this.mapWebsite(res.rows[0]);
  }

  async findWebsiteById(id: string): Promise<WebsiteRecord | null> {
    const res = await this.pool.query('SELECT * FROM websites WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? this.mapWebsite(res.rows[0]) : null;
  }

  async findWebsiteByDomain(domain: string): Promise<WebsiteRecord | null> {
    const res = await this.pool.query('SELECT * FROM websites WHERE LOWER(domain) = LOWER($1) LIMIT 1', [domain]);
    return res.rows[0] ? this.mapWebsite(res.rows[0]) : null;
  }

  async findWebsiteByAppId(appId: string): Promise<WebsiteRecord | null> {
    const res = await this.pool.query('SELECT * FROM websites WHERE app_id = $1 LIMIT 1', [appId]);
    return res.rows[0] ? this.mapWebsite(res.rows[0]) : null;
  }

  async listWebsitesByPublisher(publisherId: string): Promise<WebsiteRecord[]> {
    const res = await this.pool.query('SELECT * FROM websites WHERE publisher_id = $1 ORDER BY created_at DESC', [publisherId]);
    return res.rows.map((r: any) => this.mapWebsite(r));
  }

  async listAllWebsites(status?: string): Promise<WebsiteRecord[]> {
    const res = status
      ? await this.pool.query('SELECT * FROM websites WHERE status = $1 ORDER BY created_at DESC', [status])
      : await this.pool.query('SELECT * FROM websites ORDER BY created_at DESC');
    return res.rows.map((r: any) => this.mapWebsite(r));
  }

  async updateWebsite(id: string, updates: Partial<WebsiteRecord>): Promise<WebsiteRecord | null> {
    const fields: string[] = [];
    const values: any[] = [];
    const map: Array<[keyof WebsiteRecord, string]> = [
      ['appId', 'app_id'],
      ['name', 'name'],
      ['challengeVerified', 'challenge_verified'],
      ['categoryTags', 'category_tags'],
      ['status', 'status'],
      ['rejectionReason', 'rejection_reason'],
    ];
    for (const [prop, col] of map) {
      if (updates[prop] !== undefined) {
        values.push(updates[prop]);
        fields.push(`${col} = $${values.length}`);
      }
    }
    if (fields.length === 0) return this.findWebsiteById(id);
    values.push(id);
    const res = await this.pool.query(
      `UPDATE websites SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING *`,
      values,
    );
    return res.rows[0] ? this.mapWebsite(res.rows[0]) : null;
  }

  async recordVerificationEvent(event: {
    entityId: string;
    entityType: string;
    status: string;
    adminId?: string;
    reason?: string;
    metadata?: Record<string, any>;
  }) {
    const res = await this.pool.query(
      `INSERT INTO verification_events (id, entity_id, entity_type, status, admin_id, reason, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [
        uuidv4(),
        event.entityId,
        event.entityType,
        event.status,
        event.adminId ?? null,
        event.reason ?? null,
        JSON.stringify(event.metadata || {}),
      ],
    );
    const r = res.rows[0];
    return {
      id: r.id,
      entityId: r.entity_id,
      entityType: r.entity_type,
      status: r.status,
      adminId: r.admin_id ?? undefined,
      reason: r.reason ?? undefined,
      metadata: r.metadata || {},
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async listVerificationEvents(entityId: string): Promise<any[]> {
    const res = await this.pool.query(
      'SELECT * FROM verification_events WHERE entity_id = $1 ORDER BY created_at DESC',
      [entityId],
    );
    return res.rows.map((r: any) => ({
      id: r.id,
      entityId: r.entity_id,
      entityType: r.entity_type,
      status: r.status,
      adminId: r.admin_id ?? undefined,
      reason: r.reason ?? undefined,
      metadata: r.metadata || {},
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  // --------------------------------------------------------------------------
  // MEDIATION CONFIGS (MULTI-INSTANCE PERSISTENT)
  // --------------------------------------------------------------------------
  async upsertMediationConfig(input: {
    publisherId: string;
    adUnitId: string;
    provider: MediationProvider;
    placementId: string;
    appKeyOrId?: string;
    priority?: number;
    ecpmFloor?: number;
    isEnabled?: boolean;
  }): Promise<MediationPlacementConfig> {
    return this.withTransaction(async client => {
      const existingRes = await client.query(
        'SELECT * FROM mediation_configs WHERE ad_unit_id = $1 AND provider = $2 FOR UPDATE',
        [input.adUnitId, input.provider],
      );
      if (existingRes.rows[0]) {
        const existing = existingRes.rows[0];
        if (existing.publisher_id !== input.publisherId) {
          throw new BadRequestException('Ad unit mediation config belongs to another publisher');
        }
        const updated = await client.query(
          `UPDATE mediation_configs
           SET placement_id = $1,
               app_key_or_id = COALESCE($2, app_key_or_id),
               priority = COALESCE($3, priority),
               ecpm_floor = COALESCE($4, ecpm_floor),
               is_enabled = COALESCE($5, is_enabled),
               updated_at = NOW()
           WHERE id = $6
           RETURNING *`,
          [
            input.placementId.trim(),
            input.appKeyOrId?.trim() ?? null,
            input.priority ?? null,
            input.ecpmFloor ?? null,
            input.isEnabled ?? null,
            existing.id,
          ],
        );
        return this.mapMediationConfig(updated.rows[0]);
      }

      const inserted = await client.query(
        `INSERT INTO mediation_configs (
          id, ad_unit_id, publisher_id, provider, placement_id, app_key_or_id,
          priority, ecpm_floor, is_enabled
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        RETURNING *`,
        [
          uuidv4(),
          input.adUnitId,
          input.publisherId,
          input.provider,
          input.placementId.trim(),
          input.appKeyOrId?.trim() ?? null,
          input.priority ?? 10,
          input.ecpmFloor ?? 0,
          input.isEnabled ?? true,
        ],
      );
      return this.mapMediationConfig(inserted.rows[0]);
    });
  }

  async listMediationConfigs(publisherId: string, adUnitId?: string): Promise<MediationPlacementConfig[]> {
    const res = adUnitId
      ? await this.pool.query(
          `SELECT * FROM mediation_configs
           WHERE publisher_id = $1 AND ad_unit_id = $2
           ORDER BY ecpm_floor DESC, priority ASC`,
          [publisherId, adUnitId],
        )
      : await this.pool.query(
          `SELECT * FROM mediation_configs
           WHERE publisher_id = $1
           ORDER BY ecpm_floor DESC, priority ASC`,
          [publisherId],
        );
    return res.rows.map((r: any) => this.mapMediationConfig(r));
  }

  async listMediationConfigsByAdUnit(adUnitId: string): Promise<MediationPlacementConfig[]> {
    const res = await this.pool.query(
      `SELECT * FROM mediation_configs
       WHERE ad_unit_id = $1 AND is_enabled = TRUE
       ORDER BY ecpm_floor DESC, priority ASC`,
      [adUnitId],
    );
    return res.rows.map((r: any) => this.mapMediationConfig(r));
  }

  async deleteMediationConfig(id: string, publisherId: string): Promise<boolean> {
    const res = await this.pool.query(
      'DELETE FROM mediation_configs WHERE id = $1 AND publisher_id = $2 RETURNING id',
      [id, publisherId],
    );
    return res.rows.length > 0;
  }

  // --------------------------------------------------------------------------
  // HELPERS & ROW MAPPERS
  // --------------------------------------------------------------------------
  private async attachCreatives(campRows: any[]): Promise<CampaignRecord[]> {
    if (campRows.length === 0) return [];
    const campIds = campRows.map(r => r.id);
    const creRes = await this.pool.query(
      'SELECT * FROM creatives WHERE campaign_id = ANY($1::uuid[])',
      [campIds],
    );
    const creMap = new Map<string, CreativeRecord>();
    for (const row of creRes.rows) {
      if (!creMap.has(row.campaign_id)) {
        creMap.set(row.campaign_id, this.mapCreative(row));
      }
    }
    return campRows.map(row => this.mapCampaign(row, creMap.get(row.id)));
  }

  private mapUser(row: any): UserRecord {
    return {
      id: row.id,
      email: row.email,
      passwordHash: row.password_hash,
      fullName: row.full_name,
      companyName: row.company_name ?? undefined,
      websiteUrl: row.website_url ?? undefined,
      country: row.country,
      role: row.role as UserRole,
      verificationStatus: row.verification_status as VerificationStatus,
      mfaEnabled: Boolean(row.mfa_enabled),
      mfaSecret: row.mfa_secret ?? undefined,
      mfaBackupCodes: row.mfa_backup_codes ?? undefined,
      isActive: Boolean(row.is_active),
      failedLoginAttempts: Number(row.failed_login_attempts || 0),
      lockoutUntil: row.lockout_until ? new Date(row.lockout_until).toISOString() : undefined,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapApiKey(row: any): ApiKeyRecord {
    return {
      id: row.id,
      userId: row.user_id,
      name: row.name,
      keyPrefix: row.key_prefix,
      keyHash: row.key_hash,
      permissions: row.permissions || [],
      isActive: Boolean(row.is_active),
      lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : undefined,
      expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : undefined,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  private mapApp(row: any): AppRecord {
    return {
      id: row.id,
      publisherId: row.publisher_id,
      name: row.name,
      bundleId: row.bundle_id,
      platform: row.platform as AppPlatform,
      storeUrl: row.store_url ?? undefined,
      isSideloaded: Boolean(row.is_sideloaded),
      testModeEnabled: Boolean(row.test_mode_enabled),
      status: row.status as AppStatus,
      rejectionReason: row.rejection_reason ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapAdUnit(row: any): AdUnitRecord {
    return {
      id: row.id,
      appId: row.app_id,
      publisherId: row.publisher_id,
      name: row.name,
      format: row.format as AdFormat,
      floorCpm: Number(row.floor_cpm),
      floorCpc: row.floor_cpc !== null && row.floor_cpc !== undefined ? Number(row.floor_cpc) : undefined,
      refreshIntervalSeconds: row.refresh_interval_seconds ?? undefined,
      rewardAmount: row.reward_amount ?? undefined,
      rewardItem: row.reward_item ?? undefined,
      isActive: Boolean(row.is_active),
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapCampaign(row: any, creative?: CreativeRecord): CampaignRecord {
    return {
      id: row.id,
      advertiserId: row.advertiser_id,
      name: row.name,
      format: row.format as AdFormat,
      pricingModel: row.pricing_model as PricingModel,
      bidAmount: Number(row.bid_amount),
      dailyBudget: Number(row.daily_budget),
      totalBudget: Number(row.total_budget),
      spentTotal: Number(row.spent_total),
      spentToday: Number(row.spent_today || 0),
      status: row.status as CampaignStatus,
      pacing: row.pacing,
      targeting: row.targeting || {},
      frequencyCap: row.frequency_cap ?? undefined,
      startDate: new Date(row.start_date).toISOString(),
      endDate: row.end_date ? new Date(row.end_date).toISOString() : undefined,
      creative,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapCreative(row: any): CreativeRecord {
    return {
      id: row.id,
      campaignId: row.campaign_id,
      title: row.title,
      description: row.description ?? undefined,
      assetUrl: row.asset_url,
      companionUrl: row.companion_url ?? undefined,
      videoDuration: row.video_duration ?? undefined,
      callToAction: row.call_to_action,
      landingUrl: row.landing_url,
      width: row.width ?? undefined,
      height: row.height ?? undefined,
      mimeType: row.mime_type,
      status: row.status as CreativeStatus,
      rejectionReason: row.rejection_reason ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapAdEvent(row: any): AdEventRecord {
    return {
      id: row.id,
      adId: row.ad_id,
      eventType: row.event_type as TrackingEventType,
      appId: row.app_id ?? undefined,
      adUnitId: row.ad_unit_id ?? undefined,
      campaignId: row.campaign_id ?? undefined,
      creativeId: row.creative_id ?? undefined,
      publisherId: row.publisher_id ?? undefined,
      advertiserId: row.advertiser_id ?? undefined,
      ipHash: row.ip_hash,
      country: row.country ?? undefined,
      clearingPrice: Number(row.clearing_price),
      publisherShare: Number(row.publisher_share),
      platformFee: Number(row.platform_fee),
      isValid: Boolean(row.is_valid),
      isTestMode: Boolean(row.is_test_mode),
      fraudScore: Number(row.fraud_score || 0),
      nonce: row.nonce,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  private mapFinancialAccount(row: any): FinancialAccount {
    return {
      id: row.id,
      userId: row.user_id ?? undefined,
      accountType: row.account_type as LedgerAccountType,
      currency: row.currency,
      availableBalance: Number(row.available_balance),
      pendingBalance: Number(row.pending_balance),
      lifetimeEarnings: Number(row.lifetime_earnings),
      lifetimeSpend: Number(row.lifetime_spend),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapLedgerEntry(row: any): LedgerEntry {
    return {
      id: row.id,
      transactionId: row.transaction_id,
      accountId: row.account_id,
      accountType: row.account_type as LedgerAccountType,
      entryType: row.entry_type as EntryType,
      amount: Number(row.amount),
      currency: row.currency,
      balanceAfter: Number(row.balance_after),
      referenceId: row.reference_id,
      referenceType: row.reference_type,
      description: row.description,
      previousHash: row.previous_hash,
      entryHash: row.entry_hash,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  private mapPayout(row: any): PayoutRecord {
    return {
      id: row.id,
      publisherId: row.publisher_id,
      amount: Number(row.amount),
      currency: row.currency,
      method: row.method,
      details: row.details || {},
      status: row.status as PayoutStatus,
      rejectionReason: row.rejection_reason ?? undefined,
      transactionRef: row.transaction_ref ?? undefined,
      requestedAt: new Date(row.requested_at).toISOString(),
      processedAt: row.processed_at ? new Date(row.processed_at).toISOString() : undefined,
    };
  }

  private mapPrivacyRequest(row: any): PrivacyRequestRecord {
    return {
      id: row.id,
      email: row.email,
      reason: row.reason ?? undefined,
      status: row.status,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  private mapAdvertiserProfile(row: any): AdvertiserProfileRecord {
    return {
      id: row.id,
      userId: row.user_id,
      companyName: row.company_name,
      companyWebsite: row.company_website,
      businessType: row.business_type as BusinessType,
      taxId: row.tax_id ?? undefined,
      billingAddress: row.billing_address || {},
      contactEmail: row.contact_email,
      contactPhone: row.contact_phone ?? undefined,
      verificationStatus: row.verification_status as AdvertiserVerificationStatus,
      verificationDocuments: row.verification_documents || [],
      reviewedBy: row.reviewed_by ?? undefined,
      reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : undefined,
      rejectionReason: row.rejection_reason ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapPublisherProfile(row: any): PublisherProfileRecord {
    return {
      id: row.id,
      userId: row.user_id,
      companyName: row.company_name ?? undefined,
      website: row.website ?? undefined,
      publisherType: row.publisher_type as PublisherType,
      payoutMethod: (row.payout_method as PayoutMethodType) ?? undefined,
      payoutDetails: row.payout_details || {},
      taxId: row.tax_id ?? undefined,
      contactEmail: row.contact_email,
      verificationStatus: row.verification_status as PublisherVerificationStatus,
      verificationDocuments: row.verification_documents || [],
      reviewedBy: row.reviewed_by ?? undefined,
      reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : undefined,
      rejectionReason: row.rejection_reason ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapMediationConfig(row: any): MediationPlacementConfig {
    return {
      id: row.id,
      adUnitId: row.ad_unit_id,
      publisherId: row.publisher_id,
      provider: row.provider as MediationProvider,
      placementId: row.placement_id,
      appKeyOrId: row.app_key_or_id ?? undefined,
      priority: Number(row.priority),
      ecpmFloor: Number(row.ecpm_floor),
      isEnabled: Boolean(row.is_enabled),
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  private mapWebsite(row: any): WebsiteRecord {
    return {
      id: row.id,
      publisherId: row.publisher_id,
      appId: row.app_id ?? undefined,
      domain: row.domain,
      name: row.name,
      ownershipVerificationMethod: row.ownership_verification_method as OwnershipVerificationMethod,
      challengeToken: row.challenge_token,
      challengeVerified: Boolean(row.challenge_verified),
      categoryTags: row.category_tags ?? undefined,
      status: row.status as WebsiteRecord['status'],
      rejectionReason: row.rejection_reason ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }
}
