import { Injectable, OnModuleInit, OnModuleDestroy, Logger, BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { Pool, PoolClient } from 'pg';
import {
  UserRole,
  VerificationStatus,
  LedgerAccountType,
  EntryType,
  LedgerEntry,
  FinancialAccount,
  AppStatus,
  AppPlatform,
  AdFormat,
  CampaignStatus,
  PricingModel,
  CreativeStatus,
  TrackingEventType,
  PayoutStatus
} from '@admost/shared-types';
import { CryptoUtil } from '../common/utils/crypto.util';
import { loadConfiguration, AppConfig } from '../config/configuration';
import { Phase2DatabaseState, EMPTY_PHASE2_STATE } from './database.phase2';
import { PostgresNormalizedRepository } from './postgres-repository';

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  companyName?: string;
  websiteUrl?: string;
  country: string;
  role: UserRole;
  verificationStatus: VerificationStatus;
  mfaEnabled: boolean;
  mfaSecret?: string;
  mfaBackupCodes?: string[];
  isActive: boolean;
  failedLoginAttempts: number;
  lockoutUntil?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApiKeyRecord {
  id: string;
  userId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  permissions: string[];
  isActive: boolean;
  lastUsedAt?: string;
  expiresAt?: string;
  createdAt: string;
}

export interface AppRecord {
  id: string;
  publisherId: string;
  name: string;
  bundleId: string;
  platform: AppPlatform;
  storeUrl?: string;
  isSideloaded: boolean;
  testModeEnabled: boolean;
  status: AppStatus;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdUnitRecord {
  id: string;
  appId: string;
  publisherId: string;
  name: string;
  format: AdFormat;
  floorCpm: number;
  floorCpc?: number;
  refreshIntervalSeconds?: number;
  rewardAmount?: number;
  rewardItem?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreativeRecord {
  id: string;
  campaignId: string;
  title: string;
  description?: string;
  assetUrl: string;
  companionUrl?: string;
  videoDuration?: number;
  callToAction: string;
  landingUrl: string;
  width?: number;
  height?: number;
  mimeType: string;
  status: CreativeStatus;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignRecord {
  id: string;
  advertiserId: string;
  name: string;
  format: AdFormat;
  pricingModel: PricingModel;
  bidAmount: number;
  dailyBudget: number;
  totalBudget: number;
  spentTotal: number;
  spentToday: number;
  status: CampaignStatus;
  pacing: 'EVEN' | 'ASAP';
  targeting: {
    countries?: string[];
    devices?: ('MOBILE' | 'TABLET' | 'DESKTOP')[];
    osVersions?: { minAndroidApi?: number; maxAndroidApi?: number };
    categories?: string[];
  };
  frequencyCap?: {
    impressions: number;
    windowSeconds: number;
  };
  startDate: string;
  endDate?: string;
  creative?: CreativeRecord;
  createdAt: string;
  updatedAt: string;
}

export interface AdEventRecord {
  id: string;
  adId: string;
  eventType: TrackingEventType;
  appId?: string;
  adUnitId?: string;
  campaignId?: string;
  creativeId?: string;
  publisherId?: string;
  advertiserId?: string;
  ipHash: string;
  country?: string;
  clearingPrice: number;
  publisherShare: number;
  platformFee: number;
  isValid: boolean;
  isTestMode: boolean;
  fraudScore: number;
  nonce: string;
  createdAt: string;
}

export interface PayoutRecord {
  id: string;
  publisherId: string;
  amount: number;
  currency: string;
  method: string;
  details: Record<string, string>;
  status: PayoutStatus;
  rejectionReason?: string;
  transactionRef?: string;
  requestedAt: string;
  processedAt?: string;
}

export interface PrivacyRequestRecord {
  id: string;
  email: string;
  reason?: string;
  status: 'PENDING' | 'COMPLETED' | 'REJECTED';
  createdAt: string;
}

export interface DatabaseState {
  users: UserRecord[];
  apiKeys: ApiKeyRecord[];
  financialAccounts: FinancialAccount[];
  ledgerEntries: LedgerEntry[];
  apps: AppRecord[];
  adUnits: AdUnitRecord[];
  campaigns: CampaignRecord[];
  creatives: CreativeRecord[];
  adEvents: AdEventRecord[];
  payouts: PayoutRecord[];
  privacyRequests: PrivacyRequestRecord[];
  fraudAlerts: any[];
  auditLogs: any[];
  lastLedgerHash: string;
  phase2: Phase2DatabaseState;
  _counters: { appSeq: number; adUnitSeq: number };
  _schemaVersion: number;
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private config: AppConfig;
  private dbFilePath: string;
  private pgPool?: Pool;
  private pgLockClient?: PoolClient;
  private pgRepo?: PostgresNormalizedRepository;
  private persistenceQueue: Promise<void> = Promise.resolve();
  private state: DatabaseState = {
    users: [],
    apiKeys: [],
    financialAccounts: [],
    ledgerEntries: [],
    apps: [],
    adUnits: [],
    campaigns: [],
    creatives: [],
    adEvents: [],
    payouts: [],
    privacyRequests: [],
    fraudAlerts: [],
    auditLogs: [],
    lastLedgerHash: '0000000000000000000000000000000000000000000000000000000000000000',
    phase2: { ...EMPTY_PHASE2_STATE },
    _counters: { appSeq: 0, adUnitSeq: 0 },
    _schemaVersion: 2,
  };

  constructor() {
    this.config = loadConfiguration();
    const defaultDbFile = path.join(path.resolve(process.cwd(), 'data'), 'admost_store.json');
    this.dbFilePath = path.resolve(process.env.DATABASE_FILE_PATH?.trim() || defaultDbFile);
    const dataDir = path.dirname(this.dbFilePath);
    if (this.config.nodeEnv !== 'production' && this.config.database.type !== 'postgres' && !fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
  }

  getPostgresRepository(): PostgresNormalizedRepository | undefined {
    return this.pgRepo;
  }

  async onModuleInit() {
    if (this.config.nodeEnv === 'production') {
      throw new Error('Production startup is blocked: normalized PostgreSQL integration requires live database verification before production enablement.');
    }
    if (this.config.database.type === 'postgres') {
      if (process.env.DATABASE_MODE === 'normalized') {
        this.pgPool = new Pool({ connectionString: this.config.database.url, max: 20 });
        this.pgRepo = new PostgresNormalizedRepository(this.pgPool);
        const schemaCheck = await this.pgRepo.verifySchemaReady();
        if (!schemaCheck.ready) {
          await this.pgPool.end();
          this.pgPool = undefined;
          this.pgRepo = undefined;
          throw new Error(`Normalized PostgreSQL schema incomplete; missing tables: ${schemaCheck.missingTables.join(', ')}`);
        }
        await this.pgRepo.seedDefaultPlatformAccounts();
        this.logger.log('Database initialized (Normalized multi-instance PostgreSQL mode).');
        return;
      }

      try {
        await this.initializePostgresState();
        await this.migrateSchema();
        await this.seedDefaultPlatformAccounts();
        this.logger.log(`Database initialized (PostgreSQL single-writer state store). Users: ${this.state.users.length}, Apps: ${this.state.apps.length}, Campaigns: ${this.state.campaigns.length}`);
      } catch (error) {
        this.pgLockClient?.release();
        this.pgLockClient = undefined;
        await this.pgPool?.end();
        this.pgPool = undefined;
        throw error;
      }
      return;
    }

    await this.loadStateFromFile();
    await this.seedDefaultPlatformAccounts();
    this.logger.log(`Database initialized (File-backed store: ${this.dbFilePath}). Users: ${this.state.users.length}, Apps: ${this.state.apps.length}, Campaigns: ${this.state.campaigns.length}`);
  }

  async onModuleDestroy() {
    if (!this.pgPool) return;
    try {
      await this.persistenceQueue;
    } catch {
      // The failed write is logged by saveState; continue closing the connection pool.
    }
    if (this.pgLockClient) {
      try {
        await this.pgLockClient.query('SELECT pg_advisory_unlock($1, $2)', [1872659, 1]);
      } finally {
        this.pgLockClient.release();
        this.pgLockClient = undefined;
      }
    }
    await this.pgPool.end();
    this.pgPool = undefined;
  }

  private async initializePostgresState() {
    this.pgPool = new Pool({ connectionString: this.config.database.url, max: 10 });
    this.pgLockClient = await this.pgPool.connect();
    const lock = await this.pgLockClient.query('SELECT pg_try_advisory_lock($1, $2) AS locked', [1872659, 1]);
    if (!lock.rows[0]?.locked) {
      this.pgLockClient.release();
      this.pgLockClient = undefined;
      throw new Error('This state-store mode supports one API instance per database. Another instance already holds the database lock.');
    }

    await this.pgLockClient.query(`
      CREATE TABLE IF NOT EXISTS qorvyntara_app_state (
        state_key TEXT PRIMARY KEY CHECK (state_key = 'main'),
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    const stored = await this.pgLockClient.query('SELECT payload FROM qorvyntara_app_state WHERE state_key = $1', ['main']);
    if (stored.rows.length > 0) {
      this.applyLoadedState(stored.rows[0].payload);
    } else {
      await this.saveState();
    }
  }

  private async loadStateFromFile() {
    if (fs.existsSync(this.dbFilePath)) {
      try {
        const raw = fs.readFileSync(this.dbFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        this.applyLoadedState(parsed);
        // Run migration if schema version is old
        await this.migrateSchema();
      } catch (err: any) {
        this.logger.error(`Error loading database file: ${err.message}`);
      }
    }
  }

  private applyLoadedState(parsed: Partial<DatabaseState>) {
    this.state = {
      ...this.state,
      ...parsed,
      users: parsed.users || [],
      apiKeys: parsed.apiKeys || [],
      financialAccounts: parsed.financialAccounts || [],
      ledgerEntries: parsed.ledgerEntries || [],
      apps: parsed.apps || [],
      adUnits: parsed.adUnits || [],
      campaigns: parsed.campaigns || [],
      creatives: parsed.creatives || [],
      adEvents: parsed.adEvents || [],
      payouts: parsed.payouts || [],
      privacyRequests: parsed.privacyRequests || [],
      fraudAlerts: parsed.fraudAlerts || [],
      auditLogs: parsed.auditLogs || [],
      phase2: parsed.phase2 || { ...EMPTY_PHASE2_STATE },
      _counters: parsed._counters || { appSeq: 0, adUnitSeq: 0 },
      _schemaVersion: parsed._schemaVersion || 1,
    };
  }

  /** Migrate data schema from older versions to current */
  private async migrateSchema() {
    const version = this.state._schemaVersion || 1;
    if (version < 2) {
      this.logger.log('Migrating database schema from v1 to v2...');
      // Ensure phase2 state exists
      if (!this.state.phase2) {
        this.state.phase2 = { ...EMPTY_PHASE2_STATE };
      }
      // Ensure counters exist
      if (!this.state._counters) {
        this.state._counters = { appSeq: this.state.apps.length, adUnitSeq: this.state.adUnits.length };
      }
      // Add floorCpc to existing ad units
      for (const unit of this.state.adUnits) {
        if ((unit as any).floorCpc === undefined) {
          (unit as any).floorCpc = undefined;
        }
      }
      this.state._schemaVersion = 2;
      await this.saveState();
      this.logger.log('Schema migration v1→v2 completed.');
    }
  }

  /** Get a reference to the Phase 2 state (shared with Phase2Repository) */
  getPhase2State(): Phase2DatabaseState {
    return this.state.phase2;
  }

  /** Generate a unique, human-readable App ID like app_00001 */
  generateAppId(): string {
    this.state._counters.appSeq = (this.state._counters.appSeq || 0) + 1;
    return `app_${String(this.state._counters.appSeq).padStart(5, '0')}`;
  }

  /** Generate a unique, human-readable Ad Unit ID like adu_00001 */
  generateAdUnitId(): string {
    this.state._counters.adUnitSeq = (this.state._counters.adUnitSeq || 0) + 1;
    return `adu_${String(this.state._counters.adUnitSeq).padStart(5, '0')}`;
  }

  /** Persist Phase 2 state (called by Phase2Repository after mutations) */
  async persistPhase2(): Promise<void> {
    await this.saveState();
  }

  private async saveState(): Promise<void> {
    if (this.pgRepo) return;
    if (this.config.nodeEnv === 'production') {
      throw new Error('File-backed or snapshot persistence is disabled in production.');
    }
    if (this.config.database.type === 'postgres') {
      if (!this.pgPool || !this.pgLockClient) throw new Error('PostgreSQL state store is not initialized.');
      const payload = JSON.stringify(this.state);
      const operation = this.persistenceQueue.then(async () => {
        await this.pgPool!.query(`
          INSERT INTO qorvyntara_app_state (state_key, payload, updated_at)
          VALUES ('main', $1::jsonb, NOW())
          ON CONFLICT (state_key) DO UPDATE
          SET payload = EXCLUDED.payload, updated_at = NOW()
        `, [payload]);
      });
      this.persistenceQueue = operation.catch(error => {
        this.logger.error(`Error persisting PostgreSQL state: ${error.message}`);
      });
      await operation;
      return;
    }

    try {
      const tempPath = `${this.dbFilePath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tempPath, this.dbFilePath);
    } catch (err: any) {
      this.logger.error(`Error persisting database state: ${err.message}`);
      throw err;
    }
  }

  private async seedDefaultPlatformAccounts() {
    let platformAccount = this.state.financialAccounts.find(
      a => a.accountType === LedgerAccountType.PLATFORM_REVENUE && !a.userId
    );
    if (!platformAccount) {
      platformAccount = {
        id: uuidv4(),
        accountType: LedgerAccountType.PLATFORM_REVENUE,
        currency: 'USD',
        availableBalance: 0,
        pendingBalance: 0,
        lifetimeEarnings: 0,
        lifetimeSpend: 0,
        updatedAt: new Date().toISOString()
      };
      this.state.financialAccounts.push(platformAccount);
      await this.saveState();
    }
  }

  // --------------------------------------------------------------------------
  // USER REPOSITORY
  // --------------------------------------------------------------------------
  async findUserByEmail(email: string): Promise<UserRecord | null> {
    if (this.pgRepo) return this.pgRepo.findUserByEmail(email);
    const normalized = email.trim().toLowerCase();
    const user = this.state.users.find(u => u.email.toLowerCase() === normalized);
    return user ? { ...user } : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    if (this.pgRepo) return this.pgRepo.findUserById(id);
    const user = this.state.users.find(u => u.id === id);
    return user ? { ...user } : null;
  }

  async createUser(data: Omit<UserRecord, 'id' | 'createdAt' | 'updatedAt' | 'failedLoginAttempts' | 'isActive'>): Promise<UserRecord> {
    if (this.pgRepo) return this.pgRepo.createUser(data);
    const now = new Date().toISOString();
    const user: UserRecord = {
      ...data,
      id: uuidv4(),
      email: data.email.trim().toLowerCase(),
      isActive: true,
      failedLoginAttempts: 0,
      createdAt: now,
      updatedAt: now
    };
    this.state.users.push(user);

    const accountType =
      user.role === UserRole.ADVERTISER
        ? LedgerAccountType.ADVERTISER
        : LedgerAccountType.PUBLISHER;

    const account: FinancialAccount = {
      id: uuidv4(),
      userId: user.id,
      accountType,
      currency: 'USD',
      availableBalance: 0,
      pendingBalance: 0,
      lifetimeEarnings: 0,
      lifetimeSpend: 0,
      updatedAt: now
    };
    this.state.financialAccounts.push(account);

    await this.saveState();
    return { ...user };
  }

  async updateUser(id: string, updates: Partial<UserRecord>): Promise<UserRecord | null> {
    if (this.pgRepo) return this.pgRepo.updateUser(id, updates);
    const idx = this.state.users.findIndex(u => u.id === id);
    if (idx === -1) return null;

    this.state.users[idx] = {
      ...this.state.users[idx],
      ...updates,
      updatedAt: new Date().toISOString()
    };
    await this.saveState();
    return { ...this.state.users[idx] };
  }

  async listUsers(role?: UserRole, verificationStatus?: VerificationStatus): Promise<UserRecord[]> {
    if (this.pgRepo) return this.pgRepo.listUsers(role, verificationStatus);
    let list = this.state.users;
    if (role) {
      list = list.filter(u => u.role === role);
    }
    if (verificationStatus) {
      list = list.filter(u => u.verificationStatus === verificationStatus);
    }
    return list.map(u => ({ ...u }));
  }

  // --------------------------------------------------------------------------
  // API KEY REPOSITORY
  // --------------------------------------------------------------------------
  async createApiKey(record: Omit<ApiKeyRecord, 'id' | 'createdAt' | 'isActive'>): Promise<ApiKeyRecord> {
    if (this.pgRepo) return this.pgRepo.createApiKey(record);
    const item: ApiKeyRecord = {
      ...record,
      id: uuidv4(),
      isActive: true,
      createdAt: new Date().toISOString()
    };
    this.state.apiKeys.push(item);
    await this.saveState();
    return { ...item };
  }

  async findApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null> {
    if (this.pgRepo) return this.pgRepo.findApiKeyByHash(keyHash);
    const key = this.state.apiKeys.find(k => k.keyHash === keyHash && k.isActive);
    return key ? { ...key } : null;
  }

  async markApiKeyUsed(id: string): Promise<void> {
    if (this.pgRepo) return this.pgRepo.markApiKeyUsed(id);
    const key = this.state.apiKeys.find(item => item.id === id && item.isActive);
    if (!key) return;
    key.lastUsedAt = new Date().toISOString();
    await this.saveState();
  }

  async listApiKeysByUser(userId: string): Promise<ApiKeyRecord[]> {
    if (this.pgRepo) return this.pgRepo.listApiKeysByUser(userId);
    return this.state.apiKeys
      .filter(k => k.userId === userId && k.isActive)
      .map(k => ({ ...k }));
  }

  async revokeApiKey(id: string, userId: string): Promise<boolean> {
    if (this.pgRepo) return this.pgRepo.revokeApiKey(id, userId);
    const key = this.state.apiKeys.find(k => k.id === id && k.userId === userId);
    if (!key) return false;
    key.isActive = false;
    await this.saveState();
    return true;
  }

  // --------------------------------------------------------------------------
  // INVENTORY REPOSITORY (APPS & AD UNITS)
  // --------------------------------------------------------------------------
  async createApp(data: Omit<AppRecord, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'testModeEnabled'> & { id?: string }): Promise<AppRecord> {
    if (this.pgRepo) return this.pgRepo.createApp(data);
    const now = new Date().toISOString();
    const app: AppRecord = {
      ...data,
      id: data.id || this.generateAppId(),
      status: AppStatus.PENDING,
      testModeEnabled: true, // Test mode is immediately available for sideloaded APKs
      createdAt: now,
      updatedAt: now
    };
    this.state.apps.push(app);
    await this.saveState();
    return { ...app };
  }

  async findAppById(id: string): Promise<AppRecord | null> {
    if (this.pgRepo) return this.pgRepo.findAppById(id);
    const app = this.state.apps.find(a => a.id === id);
    return app ? { ...app } : null;
  }

  async listAppsByPublisher(publisherId: string): Promise<AppRecord[]> {
    if (this.pgRepo) return this.pgRepo.listAppsByPublisher(publisherId);
    return this.state.apps.filter(a => a.publisherId === publisherId).map(a => ({ ...a }));
  }

  async listAllApps(status?: AppStatus): Promise<AppRecord[]> {
    if (this.pgRepo) return this.pgRepo.listAllApps(status);
    let list = this.state.apps;
    if (status) {
      list = list.filter(a => a.status === status);
    }
    return list.map(a => ({ ...a }));
  }

  async updateAppStatus(id: string, status: AppStatus, rejectionReason?: string): Promise<AppRecord | null> {
    if (this.pgRepo) return this.pgRepo.updateAppStatus(id, status, rejectionReason);
    const app = this.state.apps.find(a => a.id === id);
    if (!app) return null;
    app.status = status;
    if (status === AppStatus.APPROVED) app.testModeEnabled = false;
    if (rejectionReason) app.rejectionReason = rejectionReason;
    app.updatedAt = new Date().toISOString();
    await this.saveState();
    return { ...app };
  }

  async createAdUnit(data: Omit<AdUnitRecord, 'id' | 'createdAt' | 'updatedAt' | 'isActive'>): Promise<AdUnitRecord> {
    if (this.pgRepo) return this.pgRepo.createAdUnit(data);
    const now = new Date().toISOString();
    const adUnit: AdUnitRecord = {
      ...data,
      id: uuidv4(),
      floorCpm: Number(data.floorCpm.toFixed(4)),
      isActive: true,
      createdAt: now,
      updatedAt: now
    };
    this.state.adUnits.push(adUnit);
    await this.saveState();
    return { ...adUnit };
  }

  async findAdUnitById(id: string): Promise<AdUnitRecord | null> {
    if (this.pgRepo) return this.pgRepo.findAdUnitById(id);
    const unit = this.state.adUnits.find(u => u.id === id);
    return unit ? { ...unit } : null;
  }

  async listAdUnitsByApp(appId: string): Promise<AdUnitRecord[]> {
    if (this.pgRepo) return this.pgRepo.listAdUnitsByApp(appId);
    return this.state.adUnits.filter(u => u.appId === appId).map(u => ({ ...u }));
  }

  async listAdUnitsByPublisher(publisherId: string): Promise<AdUnitRecord[]> {
    if (this.pgRepo) return this.pgRepo.listAdUnitsByPublisher(publisherId);
    return this.state.adUnits.filter(u => u.publisherId === publisherId).map(u => ({ ...u }));
  }

  // --------------------------------------------------------------------------
  // CAMPAIGNS & CREATIVES REPOSITORY
  // --------------------------------------------------------------------------
  async createCampaign(data: Omit<CampaignRecord, 'id' | 'createdAt' | 'updatedAt' | 'spentTotal' | 'spentToday' | 'status'>): Promise<CampaignRecord> {
    if (this.pgRepo) return this.pgRepo.createCampaign(data);
    const now = new Date().toISOString();
    const campaign: CampaignRecord = {
      ...data,
      id: uuidv4(),
      spentTotal: 0,
      spentToday: 0,
      status: CampaignStatus.PENDING_APPROVAL, // Campaigns require approval & funding
      createdAt: now,
      updatedAt: now
    };
    this.state.campaigns.push(campaign);
    await this.saveState();
    return { ...campaign };
  }

  async findCampaignById(id: string): Promise<CampaignRecord | null> {
    if (this.pgRepo) return this.pgRepo.findCampaignById(id);
    const c = this.state.campaigns.find(camp => camp.id === id);
    return c ? { ...c } : null;
  }

  async listCampaignsByAdvertiser(advertiserId: string): Promise<CampaignRecord[]> {
    if (this.pgRepo) return this.pgRepo.listCampaignsByAdvertiser(advertiserId);
    return this.state.campaigns.filter(c => c.advertiserId === advertiserId).map(c => ({ ...c }));
  }

  async listActiveCampaigns(format?: AdFormat): Promise<CampaignRecord[]> {
    if (this.pgRepo) return this.pgRepo.listActiveCampaigns(format);
    let list = this.state.campaigns.filter(c => c.status === CampaignStatus.ACTIVE);
    if (format) {
      list = list.filter(c => c.format === format);
    }
    return list.map(c => ({ ...c }));
  }

  async countRecentCampaignImpressions(campaignId: string, ipHash: string, since: Date): Promise<number> {
    if (this.pgRepo) return this.pgRepo.countRecentCampaignImpressions(campaignId, ipHash, since);
    const sinceMs = since.getTime();
    return this.state.adEvents.filter(event =>
      event.campaignId === campaignId &&
      event.ipHash === ipHash &&
      event.eventType === TrackingEventType.AD_IMPRESSION &&
      event.isValid &&
      !event.isTestMode &&
      Date.parse(event.createdAt) >= sinceMs
    ).length;
  }

  async getFormatEventHistory(format: AdFormat): Promise<{ impressions: number; clicks: number; rewardedViews: number }> {
    if (this.pgRepo) return this.pgRepo.getFormatEventHistory(format);
    const campaignIds = new Set(this.state.campaigns.filter(campaign => campaign.format === format).map(campaign => campaign.id));
    const events = this.state.adEvents.filter(event =>
      event.campaignId && campaignIds.has(event.campaignId) && event.isValid && !event.isTestMode
    );
    return {
      impressions: events.filter(event => event.eventType === TrackingEventType.AD_IMPRESSION).length,
      clicks: events.filter(event => event.eventType === TrackingEventType.AD_CLICK).length,
      rewardedViews: events.filter(event => event.eventType === TrackingEventType.AD_REWARD).length
    };
  }

  async listAllCampaigns(status?: CampaignStatus): Promise<CampaignRecord[]> {
    if (this.pgRepo) return this.pgRepo.listAllCampaigns(status);
    let list = this.state.campaigns;
    if (status) {
      list = list.filter(c => c.status === status);
    }
    return list.map(c => ({ ...c }));
  }

  async updateCampaign(id: string, updates: Partial<CampaignRecord>): Promise<CampaignRecord | null> {
    if (this.pgRepo) return this.pgRepo.updateCampaign(id, updates);
    const c = this.state.campaigns.find(camp => camp.id === id);
    if (!c) return null;
    Object.assign(c, updates);
    c.updatedAt = new Date().toISOString();
    await this.saveState();
    return { ...c };
  }

  async recordCampaignSpend(campaignId: string, amount: number): Promise<void> {
    if (this.pgRepo) return this.pgRepo.recordCampaignSpend(campaignId, amount);
    const c = this.state.campaigns.find(camp => camp.id === campaignId);
    if (!c) return;
    c.spentTotal = Number((c.spentTotal + amount).toFixed(4));
    c.spentToday = Number((c.spentToday + amount).toFixed(4));
    if (c.spentTotal >= c.totalBudget) {
      c.status = CampaignStatus.COMPLETED;
    }
    await this.saveState();
  }

  // --------------------------------------------------------------------------
  // AD EVENTS & FRAUD TRACKING REPOSITORY
  // --------------------------------------------------------------------------
  async recordAdEvent(event: Omit<AdEventRecord, 'id' | 'createdAt'>): Promise<AdEventRecord> {
    if (this.pgRepo) return this.pgRepo.recordAdEvent(event);
    const now = new Date().toISOString();
    const record: AdEventRecord = {
      ...event,
      id: uuidv4(),
      createdAt: now
    };
    this.state.adEvents.push(record);
    await this.saveState();
    return { ...record };
  }

  async isNonceSeen(nonce: string, eventType: TrackingEventType): Promise<boolean> {
    if (this.pgRepo) return this.pgRepo.isNonceSeen(nonce, eventType);
    return this.state.adEvents.some(e => e.nonce === nonce && e.eventType === eventType);
  }

  async findAdEventByNonce(nonce: string, eventType: TrackingEventType): Promise<AdEventRecord | null> {
    if (this.pgRepo) return this.pgRepo.findAdEventByNonce(nonce, eventType);
    const event = this.state.adEvents.find(e => e.nonce === nonce && e.eventType === eventType);
    return event ? { ...event } : null;
  }

  async listAdEventsByPublisher(publisherId: string, limit: number = 100): Promise<AdEventRecord[]> {
    if (this.pgRepo) return this.pgRepo.listAdEventsByPublisher(publisherId, limit);
    return this.state.adEvents
      .filter(e => e.publisherId === publisherId)
      .slice(-limit)
      .reverse();
  }

  async listAdEventsByAdvertiser(advertiserId: string, limit: number = 100): Promise<AdEventRecord[]> {
    if (this.pgRepo) return this.pgRepo.listAdEventsByAdvertiser(advertiserId, limit);
    return this.state.adEvents
      .filter(e => e.advertiserId === advertiserId)
      .slice(-limit)
      .reverse();
  }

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
    if (this.pgRepo) return this.pgRepo.recordFraudAlert(alert);
    const record = {
      id: uuidv4(),
      ...alert,
      isResolved: false,
      createdAt: new Date().toISOString()
    };
    this.state.fraudAlerts.push(record);
    await this.saveState();
    return record;
  }

  async createPrivacyRequest(email: string, reason?: string): Promise<PrivacyRequestRecord> {
    if (this.pgRepo) return this.pgRepo.createPrivacyRequest(email, reason);
    const request: PrivacyRequestRecord = {
      id: uuidv4(),
      email: email.trim().toLowerCase(),
      reason: reason?.trim() || undefined,
      status: 'PENDING',
      createdAt: new Date().toISOString(),
    };
    this.state.privacyRequests.push(request);
    await this.saveState();
    return { ...request };
  }

  async listPrivacyRequests(status?: PrivacyRequestRecord['status']): Promise<PrivacyRequestRecord[]> {
    if (this.pgRepo) return this.pgRepo.listPrivacyRequests(status);
    return this.state.privacyRequests
      .filter(item => !status || item.status === status)
      .map(item => ({ ...item }))
      .reverse();
  }

  async completePrivacyRequest(id: string): Promise<PrivacyRequestRecord | null> {
    if (this.pgRepo) return this.pgRepo.completePrivacyRequestTx(id);
    const previousState = JSON.stringify(this.state);
    try {
      const request = this.state.privacyRequests.find(item => item.id === id);
      if (!request) return null;
      if (request.status !== 'PENDING') throw new BadRequestException(`Privacy request is already ${request.status}`);

      const user = this.state.users.find(item => item.email === request.email);
      if (user) {
        user.email = `deleted+${user.id}@redacted.invalid`;
        user.fullName = 'Deleted User';
        user.companyName = undefined;
        user.websiteUrl = undefined;
        user.passwordHash = uuidv4();
        user.mfaSecret = undefined;
        user.mfaBackupCodes = undefined;
        user.isActive = false;
        user.updatedAt = new Date().toISOString();
        this.state.apiKeys = this.state.apiKeys.filter(key => key.userId !== user.id);
        this.state.phase2.advertiserProfiles = this.state.phase2.advertiserProfiles.filter(profile => profile.userId !== user.id);
        this.state.phase2.publisherProfiles = this.state.phase2.publisherProfiles.filter(profile => profile.userId !== user.id);
        this.state.phase2.websites = this.state.phase2.websites.filter(website => website.publisherId !== user.id);
      }
      request.status = 'COMPLETED';
      await this.saveState();
      return { ...request };
    } catch (error) {
      this.state = JSON.parse(previousState) as DatabaseState;
      throw error;
    }
  }

  async exportUserData(userId: string): Promise<Record<string, unknown> | null> {
    if (this.pgRepo) return this.pgRepo.exportUserData(userId);
    const user = this.state.users.find(item => item.id === userId);
    if (!user) return null;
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
      apps: this.state.apps.filter(item => item.publisherId === userId),
      campaigns: this.state.campaigns.filter(item => item.advertiserId === userId),
      adEvents: this.state.adEvents.filter(item => item.publisherId === userId || item.advertiserId === userId),
      payouts: this.state.payouts.filter(item => item.publisherId === userId),
      privacyRequests: this.state.privacyRequests.filter(item => item.email === user.email),
    };
  }

  async listFraudAlerts(): Promise<any[]> {
    if (this.pgRepo) return this.pgRepo.listFraudAlerts();
    return [...this.state.fraudAlerts].reverse();
  }

  // --------------------------------------------------------------------------
  // PAYOUTS REPOSITORY
  // --------------------------------------------------------------------------
  async createPayout(data: Omit<PayoutRecord, 'id' | 'requestedAt' | 'status'>): Promise<PayoutRecord> {
    if (this.pgRepo) return this.pgRepo.createPayout(data);
    const record: PayoutRecord = {
      ...data,
      id: uuidv4(),
      status: PayoutStatus.PENDING,
      requestedAt: new Date().toISOString()
    };
    this.state.payouts.push(record);
    await this.saveState();
    return { ...record };
  }

  async reservePayoutFunds(data: Omit<PayoutRecord, 'id' | 'requestedAt' | 'status'>): Promise<PayoutRecord> {
    if (this.pgRepo) {
      return this.pgRepo.reservePayoutTx({
        publisherId: data.publisherId,
        amount: data.amount,
        method: data.method,
        details: data.details,
      });
    }
    const previousState = JSON.stringify(this.state);
    try {
      const account = this.state.financialAccounts.find(item =>
        item.userId === data.publisherId && item.accountType === LedgerAccountType.PUBLISHER,
      );
      if (!account || account.availableBalance < data.amount) {
        throw new BadRequestException(`Insufficient finalized balance. Available: $${account?.availableBalance || 0}`);
      }
      account.availableBalance = Number((account.availableBalance - data.amount).toFixed(4));
      account.pendingBalance = Number((account.pendingBalance + data.amount).toFixed(4));
      account.updatedAt = new Date().toISOString();

      const record: PayoutRecord = {
        ...data,
        id: uuidv4(),
        status: PayoutStatus.PENDING,
        requestedAt: new Date().toISOString(),
      };
      this.state.payouts.push(record);
      await this.saveState();
      return { ...record };
    } catch (error) {
      this.state = JSON.parse(previousState) as DatabaseState;
      throw error;
    }
  }

  async rejectPayoutAndReleaseFunds(id: string, reason: string): Promise<PayoutRecord | null> {
    if (this.pgRepo) return this.pgRepo.rejectPayoutTx(id, reason);
    const previousState = JSON.stringify(this.state);
    try {
      const payout = this.state.payouts.find(item => item.id === id);
      if (!payout) return null;
      if (payout.status !== PayoutStatus.PENDING) {
        throw new BadRequestException(`Payout is already ${payout.status}`);
      }
      const account = this.state.financialAccounts.find(item =>
        item.userId === payout.publisherId && item.accountType === LedgerAccountType.PUBLISHER,
      );
      if (!account || account.pendingBalance < payout.amount) {
        throw new BadRequestException('Pending payout funds are unavailable.');
      }
      account.pendingBalance = Number((account.pendingBalance - payout.amount).toFixed(4));
      account.availableBalance = Number((account.availableBalance + payout.amount).toFixed(4));
      account.updatedAt = new Date().toISOString();
      payout.status = PayoutStatus.REJECTED;
      payout.rejectionReason = reason;
      payout.processedAt = new Date().toISOString();
      await this.saveState();
      return { ...payout };
    } catch (error) {
      this.state = JSON.parse(previousState) as DatabaseState;
      throw error;
    }
  }

  async listPayoutsByPublisher(publisherId: string): Promise<PayoutRecord[]> {
    if (this.pgRepo) return this.pgRepo.listPayoutsByPublisher(publisherId);
    return this.state.payouts.filter(p => p.publisherId === publisherId).map(p => ({ ...p }));
  }

  async listAllPayouts(status?: PayoutStatus): Promise<PayoutRecord[]> {
    if (this.pgRepo) return this.pgRepo.listAllPayouts(status);
    let list = this.state.payouts;
    if (status) {
      list = list.filter(p => p.status === status);
    }
    return list.map(p => ({ ...p }));
  }

  async updatePayoutStatus(id: string, status: PayoutStatus, rejectionReason?: string, transactionRef?: string): Promise<PayoutRecord | null> {
    if (this.pgRepo) return this.pgRepo.updatePayoutStatus(id, status, rejectionReason, transactionRef);
    const p = this.state.payouts.find(item => item.id === id);
    if (!p) return null;
    p.status = status;
    if (rejectionReason) p.rejectionReason = rejectionReason;
    if (transactionRef) p.transactionRef = transactionRef;
    p.processedAt = new Date().toISOString();
    await this.saveState();
    return { ...p };
  }

  // --------------------------------------------------------------------------
  // FINANCIAL LEDGER & ACCOUNTS (IMMUTABLE HASH-CHAINED)
  // --------------------------------------------------------------------------
  async getFinancialAccount(userId: string, accountType: LedgerAccountType): Promise<FinancialAccount | null> {
    if (this.pgRepo) return this.pgRepo.getFinancialAccount(userId, accountType);
    const acc = this.state.financialAccounts.find(
      a => a.userId === userId && a.accountType === accountType
    );
    return acc ? { ...acc } : null;
  }

  async getPlatformRevenueAccount(): Promise<FinancialAccount> {
    if (this.pgRepo) return this.pgRepo.getPlatformRevenueAccount();
    const acc = this.state.financialAccounts.find(
      a => a.accountType === LedgerAccountType.PLATFORM_REVENUE && !a.userId
    );
    if (!acc) {
      throw new Error('Platform revenue account not initialized');
    }
    return { ...acc };
  }

  async settleAndRecordAdEvent(
    eventData: Omit<AdEventRecord, 'id' | 'createdAt'>,
    settlement: { totalCost: number; publisherRevShare: number; referenceType: string },
  ): Promise<AdEventRecord> {
    if (this.pgRepo) return this.pgRepo.settleAndRecordAdEvent(eventData, settlement);
    if (settlement.totalCost <= 0) throw new BadRequestException('Settlement amount must be greater than zero.');
    const previousState = JSON.stringify(this.state);
    try {
      const advertiserAccount = this.state.financialAccounts.find(account =>
        account.userId === eventData.advertiserId && account.accountType === LedgerAccountType.ADVERTISER
      );
      const publisherAccount = this.state.financialAccounts.find(account =>
        account.userId === eventData.publisherId && account.accountType === LedgerAccountType.PUBLISHER
      );
      const platformAccount = this.state.financialAccounts.find(account =>
        account.accountType === LedgerAccountType.PLATFORM_REVENUE && !account.userId
      );
      if (!advertiserAccount || !publisherAccount || !platformAccount) {
        throw new BadRequestException('Financial accounts are not available; this event cannot be billed.');
      }

      const transactionId = uuidv4();
      const publisherShare = Number((settlement.totalCost * settlement.publisherRevShare).toFixed(4));
      const platformCommission = Number((settlement.totalCost - publisherShare).toFixed(4));
      const appendWithinTransaction = (params: {
        account: FinancialAccount;
        entryType: EntryType;
        amount: number;
        description: string;
      }) => {
        const now = new Date().toISOString();
        const account = params.account;
        let newBalance = account.availableBalance;
        if (params.entryType === EntryType.CREDIT) {
          newBalance += params.amount;
          account.lifetimeEarnings += params.amount;
        } else {
          if (newBalance < params.amount && account.accountType !== LedgerAccountType.PLATFORM_REVENUE) {
            throw new BadRequestException(`Insufficient funds: available ${account.availableBalance}, required ${params.amount}`);
          }
          newBalance -= params.amount;
          account.lifetimeSpend += params.amount;
        }
        account.availableBalance = Number(newBalance.toFixed(4));
        account.updatedAt = now;
        const previousHash = this.state.lastLedgerHash;
        const entryHash = CryptoUtil.computeLedgerHash(
          previousHash, transactionId, account.id, params.amount, params.entryType, eventData.adId, now,
        );
        const entry: LedgerEntry = {
          id: uuidv4(),
          transactionId,
          accountId: account.id,
          accountType: account.accountType,
          entryType: params.entryType,
          amount: Number(params.amount.toFixed(4)),
          currency: account.currency,
          balanceAfter: account.availableBalance,
          referenceId: eventData.adId,
          referenceType: settlement.referenceType,
          description: params.description,
          previousHash,
          entryHash,
          createdAt: now,
        };
        this.state.ledgerEntries.push(entry);
        this.state.lastLedgerHash = entryHash;
      };

      appendWithinTransaction({
        account: advertiserAccount,
        entryType: EntryType.DEBIT,
        amount: settlement.totalCost,
        description: `Delivery spend for campaign ${eventData.campaignId}`,
      });
      appendWithinTransaction({
        account: publisherAccount,
        entryType: EntryType.CREDIT,
        amount: publisherShare,
        description: `Publisher revenue share for ad unit ${eventData.adUnitId}`,
      });
      appendWithinTransaction({
        account: platformAccount,
        entryType: EntryType.CREDIT,
        amount: platformCommission,
        description: 'Network platform commission',
      });

      const campaign = this.state.campaigns.find(item => item.id === eventData.campaignId);
      if (campaign) {
        campaign.spentTotal = Number((campaign.spentTotal + settlement.totalCost).toFixed(4));
        campaign.spentToday = Number((campaign.spentToday + settlement.totalCost).toFixed(4));
        if (campaign.spentTotal >= campaign.totalBudget) campaign.status = CampaignStatus.COMPLETED;
      }

      const event: AdEventRecord = {
        ...eventData,
        id: uuidv4(),
        createdAt: new Date().toISOString(),
      };
      this.state.adEvents.push(event);
      await this.saveState();
      return { ...event };
    } catch (error) {
      this.state = JSON.parse(previousState) as DatabaseState;
      throw error;
    }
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
    if (this.pgRepo) return this.pgRepo.appendLedgerEntry(params);
    const now = new Date().toISOString();
    const account = this.state.financialAccounts.find(a => a.id === params.accountId);
    if (!account) {
      throw new Error(`Account not found: ${params.accountId}`);
    }

    let newBalance = account.availableBalance;
    if (params.entryType === EntryType.CREDIT) {
      newBalance += params.amount;
      account.lifetimeEarnings += params.amount;
    } else {
      if (newBalance < params.amount && account.accountType !== LedgerAccountType.PLATFORM_REVENUE) {
        throw new Error(`Insufficient funds: available ${account.availableBalance}, required ${params.amount}`);
      }
      newBalance -= params.amount;
      account.lifetimeSpend += params.amount;
    }
    account.availableBalance = Number(newBalance.toFixed(4));
    account.updatedAt = now;

    const previousHash = this.state.lastLedgerHash;
    const entryHash = CryptoUtil.computeLedgerHash(
      previousHash,
      params.transactionId,
      params.accountId,
      params.amount,
      params.entryType,
      params.referenceId,
      now
    );

    const entry: LedgerEntry = {
      id: uuidv4(),
      transactionId: params.transactionId,
      accountId: params.accountId,
      accountType: params.accountType,
      entryType: params.entryType,
      amount: Number(params.amount.toFixed(4)),
      currency: account.currency,
      balanceAfter: account.availableBalance,
      referenceId: params.referenceId,
      referenceType: params.referenceType,
      description: params.description,
      previousHash,
      entryHash,
      createdAt: now
    };

    this.state.ledgerEntries.push(entry);
    this.state.lastLedgerHash = entryHash;
    await this.saveState();
    return { ...entry };
  }

  async listLedgerEntries(accountId?: string, limit: number = 100): Promise<LedgerEntry[]> {
    if (this.pgRepo) return this.pgRepo.listLedgerEntries(accountId, limit);
    let list = this.state.ledgerEntries;
    if (accountId) {
      list = list.filter(e => e.accountId === accountId);
    }
    return list.slice(-limit).reverse().map(e => ({ ...e }));
  }

  async verifyLedgerIntegrity(): Promise<{ valid: boolean; inspectedCount: number; brokenIndex?: number }> {
    if (this.pgRepo) return this.pgRepo.verifyLedgerIntegrity();
    let prevHash = '0000000000000000000000000000000000000000000000000000000000000000';
    for (let i = 0; i < this.state.ledgerEntries.length; i++) {
      const entry = this.state.ledgerEntries[i];
      if (entry.previousHash !== prevHash) {
        return { valid: false, inspectedCount: i, brokenIndex: i };
      }
      const calculatedHash = CryptoUtil.computeLedgerHash(
        entry.previousHash,
        entry.transactionId,
        entry.accountId,
        entry.amount,
        entry.entryType,
        entry.referenceId,
        entry.createdAt
      );
      if (entry.entryHash !== calculatedHash) {
        return { valid: false, inspectedCount: i, brokenIndex: i };
      }
      prevHash = entry.entryHash;
    }
    return { valid: true, inspectedCount: this.state.ledgerEntries.length };
  }

  async getOperationalCounts(): Promise<{
    users: number;
    apps: number;
    activeCampaigns: number;
    adEvents: number;
    fraudAlerts: number;
    ledgerEntries: number;
  }> {
    if (this.pgRepo) return this.pgRepo.getOperationalCounts();
    return {
      users: this.state.users.length,
      apps: this.state.apps.length,
      activeCampaigns: this.state.campaigns.filter(campaign => campaign.status === CampaignStatus.ACTIVE).length,
      adEvents: this.state.adEvents.length,
      fraudAlerts: this.state.fraudAlerts.length,
      ledgerEntries: this.state.ledgerEntries.length,
    };
  }

  // --------------------------------------------------------------------------
  // AUDIT LOGS
  // --------------------------------------------------------------------------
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
    if (this.pgRepo) return this.pgRepo.logAuditEvent(params);
    const entry = {
      id: uuidv4(),
      ...params,
      createdAt: new Date().toISOString()
    };
    this.state.auditLogs.push(entry);
    await this.saveState();
    return entry;
  }

  async listAuditLogs(limit: number = 100): Promise<any[]> {
    if (this.pgRepo) return this.pgRepo.listAuditLogs(limit);
    return this.state.auditLogs.slice(-limit).reverse();
  }
}
