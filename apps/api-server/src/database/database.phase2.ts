// database.phase2.ts — Phase 2 in-memory extensions for DatabaseService
// These methods are mixed into DatabaseService via DatabasePhase2Mixin

import { Injectable } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import {
  BusinessType,
  AdvertiserVerificationStatus,
  PublisherType,
  PublisherVerificationStatus,
  PayoutMethodType,
  OwnershipVerificationMethod,
  VerificationWorkflowStatus,
} from '@admost/shared-types';

export interface AdvertiserProfileRecord {
  id: string;
  userId: string;
  companyName: string;
  companyWebsite: string;
  businessType: BusinessType;
  taxId?: string;
  billingAddress: {
    line1: string;
    line2?: string;
    city: string;
    state?: string;
    postalCode: string;
    country: string;
  };
  contactEmail: string;
  contactPhone?: string;
  verificationStatus: AdvertiserVerificationStatus;
  verificationDocuments?: { type: string; url: string; uploadedAt: string }[];
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublisherProfileRecord {
  id: string;
  userId: string;
  companyName?: string;
  website?: string;
  publisherType: PublisherType;
  payoutMethod?: PayoutMethodType;
  payoutDetails?: Record<string, string>;
  taxId?: string;
  contactEmail: string;
  verificationStatus: PublisherVerificationStatus;
  verificationDocuments?: { type: string; url: string; uploadedAt: string }[];
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebsiteRecord {
  id: string;
  publisherId: string;
  appId?: string; // linked app record id
  domain: string;
  name: string;
  ownershipVerificationMethod: OwnershipVerificationMethod;
  challengeToken: string;
  challengeVerified: boolean;
  categoryTags?: string[];
  status: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Phase2DatabaseState {
  advertiserProfiles: AdvertiserProfileRecord[];
  publisherProfiles: PublisherProfileRecord[];
  websites: WebsiteRecord[];
  verificationEvents: any[];
}

export const EMPTY_PHASE2_STATE: Phase2DatabaseState = {
  advertiserProfiles: [],
  publisherProfiles: [],
  websites: [],
  verificationEvents: [],
};

import type { PostgresNormalizedRepository } from './postgres-repository';

/** Standalone repository helper — delegates to PostgreSQL in normalized mode or phase2State in dev */
@Injectable()
export class Phase2Repository {
  private readonly getState: () => Phase2DatabaseState;

  constructor(
    stateRef: Phase2DatabaseState | (() => Phase2DatabaseState),
    private readonly persist?: () => void | Promise<void>,
    private readonly getPgRepo?: () => PostgresNormalizedRepository | undefined,
  ) {
    this.getState = typeof stateRef === 'function' ? stateRef : () => stateRef;
  }

  private get pg(): PostgresNormalizedRepository | undefined {
    return this.getPgRepo?.();
  }

  private get state(): Phase2DatabaseState {
    return this.getState();
  }

  // ------------------------------------------------------------------ Advertiser profiles
  async createAdvertiserProfile(
    data: Omit<AdvertiserProfileRecord, 'id' | 'createdAt' | 'updatedAt' | 'verificationStatus'>,
  ): Promise<AdvertiserProfileRecord> {
    if (this.pg) return this.pg.createAdvertiserProfile(data);
    const now = new Date().toISOString();
    const rec: AdvertiserProfileRecord = {
      ...data,
      id: uuidv4(),
      verificationStatus: AdvertiserVerificationStatus.PENDING,
      createdAt: now,
      updatedAt: now,
    };
    this.state.advertiserProfiles.push(rec);
    await this.persist?.();
    return { ...rec };
  }

  async findAdvertiserProfileByUserId(userId: string): Promise<AdvertiserProfileRecord | null> {
    if (this.pg) return this.pg.findAdvertiserProfileByUserId(userId);
    const p = this.state.advertiserProfiles.find(r => r.userId === userId);
    return p ? { ...p } : null;
  }

  async findAdvertiserProfileById(id: string): Promise<AdvertiserProfileRecord | null> {
    if (this.pg) return this.pg.findAdvertiserProfileById(id);
    const p = this.state.advertiserProfiles.find(r => r.id === id);
    return p ? { ...p } : null;
  }

  async updateAdvertiserProfile(
    id: string,
    updates: Partial<AdvertiserProfileRecord>,
  ): Promise<AdvertiserProfileRecord | null> {
    if (this.pg) return this.pg.updateAdvertiserProfile(id, updates);
    const idx = this.state.advertiserProfiles.findIndex(r => r.id === id);
    if (idx === -1) return null;
    this.state.advertiserProfiles[idx] = {
      ...this.state.advertiserProfiles[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    await this.persist?.();
    return { ...this.state.advertiserProfiles[idx] };
  }

  async listAdvertiserProfiles(status?: AdvertiserVerificationStatus): Promise<AdvertiserProfileRecord[]> {
    if (this.pg) return this.pg.listAdvertiserProfiles(status);
    let list = this.state.advertiserProfiles;
    if (status) list = list.filter(r => r.verificationStatus === status);
    return list.map(r => ({ ...r }));
  }

  // ------------------------------------------------------------------ Publisher profiles
  async createPublisherProfile(
    data: Omit<PublisherProfileRecord, 'id' | 'createdAt' | 'updatedAt' | 'verificationStatus'>,
  ): Promise<PublisherProfileRecord> {
    if (this.pg) return this.pg.createPublisherProfile(data);
    const now = new Date().toISOString();
    const rec: PublisherProfileRecord = {
      ...data,
      id: uuidv4(),
      verificationStatus: PublisherVerificationStatus.PENDING,
      createdAt: now,
      updatedAt: now,
    };
    this.state.publisherProfiles.push(rec);
    await this.persist?.();
    return { ...rec };
  }

  async findPublisherProfileByUserId(userId: string): Promise<PublisherProfileRecord | null> {
    if (this.pg) return this.pg.findPublisherProfileByUserId(userId);
    const p = this.state.publisherProfiles.find(r => r.userId === userId);
    return p ? { ...p } : null;
  }

  async findPublisherProfileById(id: string): Promise<PublisherProfileRecord | null> {
    if (this.pg) return this.pg.findPublisherProfileById(id);
    const p = this.state.publisherProfiles.find(r => r.id === id);
    return p ? { ...p } : null;
  }

  async updatePublisherProfile(
    id: string,
    updates: Partial<PublisherProfileRecord>,
  ): Promise<PublisherProfileRecord | null> {
    if (this.pg) return this.pg.updatePublisherProfile(id, updates);
    const idx = this.state.publisherProfiles.findIndex(r => r.id === id);
    if (idx === -1) return null;
    this.state.publisherProfiles[idx] = {
      ...this.state.publisherProfiles[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    await this.persist?.();
    return { ...this.state.publisherProfiles[idx] };
  }

  async listPublisherProfiles(status?: PublisherVerificationStatus): Promise<PublisherProfileRecord[]> {
    if (this.pg) return this.pg.listPublisherProfiles(status);
    let list = this.state.publisherProfiles;
    if (status) list = list.filter(r => r.verificationStatus === status);
    return list.map(r => ({ ...r }));
  }

  // ------------------------------------------------------------------ Website registration
  async createWebsite(
    data: Omit<WebsiteRecord, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'challengeToken' | 'challengeVerified'>,
  ): Promise<WebsiteRecord> {
    const now = new Date().toISOString();
    // Generate a unique domain-ownership challenge token
    const challengeToken = `admost-verify=${uuidv4().replace(/-/g, '')}`;
    if (this.pg) return this.pg.createWebsite({ ...data, challengeToken });
    const rec: WebsiteRecord = {
      ...data,
      id: uuidv4(),
      challengeToken,
      challengeVerified: false,
      status: 'PENDING',
      createdAt: now,
      updatedAt: now,
    };
    this.state.websites.push(rec);
    await this.persist?.();
    return { ...rec };
  }

  async findWebsiteById(id: string): Promise<WebsiteRecord | null> {
    if (this.pg) return this.pg.findWebsiteById(id);
    const w = this.state.websites.find(r => r.id === id);
    return w ? { ...w } : null;
  }

  async findWebsiteByDomain(domain: string): Promise<WebsiteRecord | null> {
    if (this.pg) return this.pg.findWebsiteByDomain(domain);
    const w = this.state.websites.find(r => r.domain === domain);
    return w ? { ...w } : null;
  }

  async findWebsiteByAppId(appId: string): Promise<WebsiteRecord | null> {
    if (this.pg) return this.pg.findWebsiteByAppId(appId);
    const website = this.state.websites.find(r => r.appId === appId);
    return website ? { ...website } : null;
  }

  async listWebsitesByPublisher(publisherId: string): Promise<WebsiteRecord[]> {
    if (this.pg) return this.pg.listWebsitesByPublisher(publisherId);
    return this.state.websites.filter(r => r.publisherId === publisherId).map(r => ({ ...r }));
  }

  async listAllWebsites(status?: string): Promise<WebsiteRecord[]> {
    if (this.pg) return this.pg.listAllWebsites(status);
    let list = this.state.websites;
    if (status) list = list.filter(r => r.status === status);
    return list.map(r => ({ ...r }));
  }

  async updateWebsite(id: string, updates: Partial<WebsiteRecord>): Promise<WebsiteRecord | null> {
    if (this.pg) return this.pg.updateWebsite(id, updates);
    const idx = this.state.websites.findIndex(r => r.id === id);
    if (idx === -1) return null;
    this.state.websites[idx] = {
      ...this.state.websites[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    await this.persist?.();
    return { ...this.state.websites[idx] };
  }

  // ------------------------------------------------------------------ Verification events
  async logVerificationEvent(params: {
    entityId: string;
    entityType: string;
    status: string;
    adminId?: string;
    reason?: string;
    metadata?: Record<string, any>;
  }) {
    if (this.pg) return this.pg.recordVerificationEvent(params);
    const ev = {
      id: uuidv4(),
      ...params,
      createdAt: new Date().toISOString(),
    };
    this.state.verificationEvents.push(ev);
    await this.persist?.();
    return ev;
  }

  async listVerificationEvents(entityId: string): Promise<any[]> {
    if (this.pg) return this.pg.listVerificationEvents(entityId);
    return this.state.verificationEvents.filter(e => e.entityId === entityId);
  }
}
