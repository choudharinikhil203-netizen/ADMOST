/**
 * Phase 2 Integration Tests (pure Jest, no @nestjs/testing dependency)
 * Tests: Advertiser profiles, Publisher profiles, Website registration,
 *        Android App registration (sideloaded + production), Ad unit floor config,
 *        Admin approval/rejection, Role-based access control, Audit logs.
 */
import { DatabaseService } from '../database/database.service';
import { Phase2Repository, EMPTY_PHASE2_STATE } from '../database/database.phase2';
import { AdvertiserProfileService } from '../profiles/advertiser-profile.service';
import { PublisherProfileService } from '../profiles/publisher-profile.service';
import { InventoryService } from '../inventory/inventory.service';
import {
  UserRole,
  VerificationStatus,
  AppPlatform,
  AppStatus,
  AdFormat,
  BusinessType,
  PublisherType,
  OwnershipVerificationMethod,
  AdvertiserVerificationStatus,
  PublisherVerificationStatus,
} from '@admost/shared-types';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const testDbFile = path.join(os.tmpdir(), `qorvyntara-${process.pid}-profiles.json`);
const priorDatabaseFilePath = process.env.DATABASE_FILE_PATH;

// ------------------------------------------------------------------ Helpers
function makeDb(): DatabaseService {
  return new DatabaseService();
}
function makePhase2Repo() {
  const state = { ...EMPTY_PHASE2_STATE };
  return new Phase2Repository(state);
}

describe('Phase 2 – Advertiser & Publisher Management', () => {
  let db: DatabaseService;
  let repo: Phase2Repository;
  let advertiserService: AdvertiserProfileService;
  let publisherService: PublisherProfileService;
  let inventoryService: InventoryService;

  let advertiserId: string;
  let publisherId: string;
  let adminId: string;

  beforeAll(async () => {
    process.env.DATABASE_FILE_PATH = testDbFile;
    if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile);
    db = makeDb();
    await db.onModuleInit();

    repo = makePhase2Repo();
    advertiserService = new AdvertiserProfileService(db, repo);
    publisherService = new PublisherProfileService(db, repo);
    inventoryService = new InventoryService(db);

    const advertiser = await db.createUser({
      email: 'adv@phase2test.com',
      passwordHash: 'hash',
      fullName: 'Test Advertiser',
      country: 'IN',
      role: UserRole.ADVERTISER,
      verificationStatus: VerificationStatus.UNVERIFIED,
      mfaEnabled: false,
    });
    advertiserId = advertiser.id;

    const publisher = await db.createUser({
      email: 'pub@phase2test.com',
      passwordHash: 'hash',
      fullName: 'Test Publisher',
      country: 'IN',
      role: UserRole.PUBLISHER,
      verificationStatus: VerificationStatus.UNVERIFIED,
      mfaEnabled: false,
    });
    publisherId = publisher.id;

    const admin = await db.createUser({
      email: 'admin@phase2test.com',
      passwordHash: 'hash',
      fullName: 'Platform Admin',
      country: 'IN',
      role: UserRole.ADMIN,
      verificationStatus: VerificationStatus.VERIFIED,
      mfaEnabled: false,
    });
    adminId = admin.id;
  });

  afterAll(() => {
    if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile);
    if (priorDatabaseFilePath === undefined) delete process.env.DATABASE_FILE_PATH;
    else process.env.DATABASE_FILE_PATH = priorDatabaseFilePath;
  });

  // ============================================================ ADVERTISER PROFILE
  describe('Advertiser Profile', () => {
    let profileId: string;

    it('should create an advertiser profile and set user to PENDING', async () => {
      const profile = await advertiserService.createProfile(advertiserId, {
        companyName: 'Acme Ads Pvt Ltd',
        companyWebsite: 'https://acmeads.com',
        businessType: BusinessType.SMB,
        taxId: 'GSTIN1234567',
        billingAddress: {
          line1: '123 MG Road',
          city: 'Bangalore',
          postalCode: '560001',
          country: 'IN',
        },
        contactEmail: 'billing@acmeads.com',
      });

      expect(profile.companyName).toBe('Acme Ads Pvt Ltd');
      expect(profile.verificationStatus).toBe(AdvertiserVerificationStatus.PENDING);
      profileId = profile.id;

      const user = await db.findUserById(advertiserId);
      expect(user?.verificationStatus).toBe(VerificationStatus.PENDING);
    });

    it('should not allow duplicate advertiser profile', async () => {
      await expect(
        advertiserService.createProfile(advertiserId, {
          companyName: 'Duplicate',
          companyWebsite: 'https://dup.com',
          businessType: BusinessType.INDIVIDUAL,
          billingAddress: { line1: 'X', city: 'Y', postalCode: 'Z', country: 'IN' },
          contactEmail: 'dup@test.com',
        }),
      ).rejects.toThrow('already exists');
    });

    it('should retrieve advertiser profile', async () => {
      const profile = await advertiserService.getMyProfile(advertiserId);
      expect(profile.id).toBe(profileId);
    });

    it('should update advertiser profile', async () => {
      const updated = await advertiserService.updateMyProfile(advertiserId, {
        contactPhone: '+919876543210',
        taxId: 'UPDATED_TAX_ID',
      });
      expect(updated.contactPhone).toBe('+919876543210');
      expect(updated.taxId).toBe('UPDATED_TAX_ID');
    });

    it('admin can list pending advertiser profiles', async () => {
      const list = await advertiserService.adminListProfiles(AdvertiserVerificationStatus.PENDING);
      expect(list.length).toBeGreaterThanOrEqual(1);
      expect(list.some(p => p.id === profileId)).toBe(true);
    });

    it('admin can approve advertiser profile and user becomes VERIFIED', async () => {
      const approved = await advertiserService.adminVerifyProfile(adminId, profileId, 'APPROVE');
      expect(approved.verificationStatus).toBe(AdvertiserVerificationStatus.VERIFIED);
      expect(approved.reviewedBy).toBe(adminId);

      const user = await db.findUserById(advertiserId);
      expect(user?.verificationStatus).toBe(VerificationStatus.VERIFIED);
    });

    it('admin can reject advertiser profile with reason', async () => {
      const user2 = await db.createUser({
        email: 'adv2@phase2test.com', passwordHash: 'hash', fullName: 'Adv 2',
        country: 'IN', role: UserRole.ADVERTISER, verificationStatus: VerificationStatus.UNVERIFIED, mfaEnabled: false,
      });
      const p2 = await advertiserService.createProfile(user2.id, {
        companyName: 'FraudCo', companyWebsite: 'https://fraud.com',
        businessType: BusinessType.INDIVIDUAL,
        billingAddress: { line1: '1', city: 'C', postalCode: '0', country: 'IN' },
        contactEmail: 'fraud@test.com',
      });
      const rejected = await advertiserService.adminVerifyProfile(adminId, p2.id, 'REJECT', 'Policy violation');
      expect(rejected.verificationStatus).toBe(AdvertiserVerificationStatus.REJECTED);
      expect(rejected.rejectionReason).toBe('Policy violation');
    });

    it('throws for invalid admin action', async () => {
      await expect(
        advertiserService.adminVerifyProfile(adminId, profileId, 'INVALID_ACTION' as any),
      ).rejects.toThrow();
    });
  });

  // ============================================================ PUBLISHER PROFILE
  describe('Publisher Profile', () => {
    let profileId: string;

    it('should create publisher profile and set user to PENDING', async () => {
      const profile = await publisherService.createProfile(publisherId, {
        companyName: 'GameApps Studio',
        website: 'https://gameapps.in',
        publisherType: PublisherType.STARTUP,
        contactEmail: 'studio@gameapps.in',
        payoutMethod: 'UPI' as any,
        payoutDetails: { upiId: 'studio@upi' },
      });
      expect(profile.publisherType).toBe(PublisherType.STARTUP);
      expect(profile.verificationStatus).toBe(PublisherVerificationStatus.PENDING);
      profileId = profile.id;

      const user = await db.findUserById(publisherId);
      expect(user?.verificationStatus).toBe(VerificationStatus.PENDING);
    });

    it('should not allow duplicate publisher profile', async () => {
      await expect(
        publisherService.createProfile(publisherId, {
          publisherType: PublisherType.INDIVIDUAL,
          contactEmail: 'dup@pub.com',
        }),
      ).rejects.toThrow('already exists');
    });

    it('admin can approve publisher profile', async () => {
      const approved = await publisherService.adminVerifyProfile(adminId, profileId, 'APPROVE');
      expect(approved.verificationStatus).toBe(PublisherVerificationStatus.VERIFIED);

      const user = await db.findUserById(publisherId);
      expect(user?.verificationStatus).toBe(VerificationStatus.VERIFIED);
    });

    it('admin can list all publisher profiles', async () => {
      const all = await publisherService.adminListProfiles();
      expect(all.length).toBeGreaterThanOrEqual(1);
    });

    it('publisher stats should return numeric totals', async () => {
      const stats = await publisherService.getStats(publisherId);
      expect(typeof stats.totalApps).toBe('number');
      expect(typeof stats.approvedApps).toBe('number');
    });
  });

  // ============================================================ ANDROID APP REGISTRATION
  describe('Android App Registration (sideloaded + production)', () => {
    let sideloadedAppId: string;

    it('should register a sideloaded Android app with test mode on', async () => {
      const app = await inventoryService.registerApp(publisherId, {
        name: 'AwesomeGame (Sideloaded)',
        bundleId: 'com.gameapps.awesomegame',
        platform: AppPlatform.ANDROID,
        isSideloaded: true,
      } as any);

      expect(app.bundleId).toBe('com.gameapps.awesomegame');
      expect(app.isSideloaded).toBe(true);
      expect(app.status).toBe(AppStatus.PENDING);
      expect(app.testModeEnabled).toBe(true); // Always true by default
      expect(typeof app.id).toBe('string');
      sideloadedAppId = app.id;
    });

    it('should prevent duplicate bundle ID on same platform for same publisher', async () => {
      await expect(
        inventoryService.registerApp(publisherId, {
          name: 'Duplicate',
          bundleId: 'com.gameapps.awesomegame',
          platform: AppPlatform.ANDROID,
        } as any),
      ).rejects.toThrow('already registered');
    });

    it('same bundle ID on a different platform is allowed', async () => {
      const webApp = await inventoryService.registerApp(publisherId, {
        name: 'AwesomeGame Web',
        bundleId: 'com.gameapps.awesomegame',
        platform: AppPlatform.WEB,
      } as any);
      expect(webApp.platform).toBe(AppPlatform.WEB);
    });

    it('admin can list all pending apps', async () => {
      const pending = await inventoryService.adminListAllApps(AppStatus.PENDING);
      expect(pending.length).toBeGreaterThanOrEqual(1);
    });

    it('admin can approve a sideloaded app', async () => {
      const approved = await inventoryService.adminApproveApp(adminId, sideloadedAppId);
      expect(approved.status).toBe(AppStatus.APPROVED);
    });

    it('admin can reject app with reason', async () => {
      const app2 = await inventoryService.registerApp(publisherId, {
        name: 'Bad App',
        bundleId: 'com.bad.app',
        platform: AppPlatform.ANDROID,
        isSideloaded: true,
      } as any);
      const rejected = await inventoryService.adminRejectApp(adminId, app2.id, 'Contains prohibited content');
      expect(rejected.status).toBe(AppStatus.REJECTED);
      expect(rejected.rejectionReason).toBe('Contains prohibited content');
    });
  });

  // ============================================================ WEBSITE REGISTRATION
  describe('Website Registration & Ownership Verification', () => {
    let websiteId: string;

    it('should register a website with DNS TXT challenge', async () => {
      const result = await publisherService.registerWebsite(publisherId, {
        domain: 'example.com',
        name: 'Example News Site',
        ownershipVerificationMethod: OwnershipVerificationMethod.DNS_TXT,
        categoryTags: ['NEWS', 'GENERAL'],
      });

      expect(result.domain).toBe('example.com');
      expect(result.challengeToken).toMatch(/^admost-verify=/);
      expect(result.verificationChallenge).toBeDefined();
      expect((result.verificationChallenge as any).method).toBe('DNS_TXT');
      websiteId = result.id;
    });

    it('should prevent duplicate domain registration', async () => {
      await expect(
        publisherService.registerWebsite(publisherId, {
          domain: 'example.com',
          name: 'Duplicate',
          ownershipVerificationMethod: OwnershipVerificationMethod.DNS_TXT,
        }),
      ).rejects.toThrow('already registered');
    });

    it('should mark website as challengeVerified after ownership check', async () => {
      const website = await repo.findWebsiteById(websiteId);
      const lookup = jest.spyOn(publisherService as any, 'lookupTxt').mockResolvedValue([[website!.challengeToken]]);
      const verified = await publisherService.verifyWebsiteOwnership(publisherId, websiteId);
      expect(verified.challengeVerified).toBe(true);
      expect(verified.status).toBe('VERIFIED');
      lookup.mockRestore();
    });

    it('should list publisher websites', async () => {
      const list = await publisherService.listMyWebsites(publisherId);
      expect(list.length).toBeGreaterThanOrEqual(1);
      expect(list.some(w => w.id === websiteId)).toBe(true);
    });

    it('should return META_TAG challenge for meta-tag verification method', async () => {
      const result = await publisherService.registerWebsite(publisherId, {
        domain: 'my-blog.in',
        name: 'My Tech Blog',
        ownershipVerificationMethod: OwnershipVerificationMethod.META_TAG,
      });
      expect((result.verificationChallenge as any).method).toBe('META_TAG');
      expect((result.verificationChallenge as any).tag).toContain('<meta');
    });

    it('should auto-create an App record (WEB platform) for the website', async () => {
      const websites = await publisherService.listMyWebsites(publisherId);
      const myWebsite = websites.find(w => w.id === websiteId);
      expect(myWebsite?.appId).toBeTruthy();

      const app = await db.findAppById(myWebsite!.appId!);
      expect(app?.platform).toBe(AppPlatform.WEB);
      expect(app?.bundleId).toBe('example.com');
    });
  });

  // ============================================================ AD UNIT IDs & FLOOR CONFIG
  describe('Unique Ad Unit IDs & CPM Floor Configuration', () => {
    let testAppId: string;

    beforeAll(async () => {
      const app = await inventoryService.registerApp(publisherId, {
        name: 'Floor Test App',
        bundleId: 'com.floor.testapp',
        platform: AppPlatform.ANDROID,
        isSideloaded: false,
      } as any);
      testAppId = app.id;
      await db.updateAppStatus(testAppId, AppStatus.APPROVED);
    });

    it('should create ad unit with custom floor CPM and return a unique ID', async () => {
      const adUnit = await inventoryService.createAdUnit(publisherId, testAppId, {
        name: 'Premium Banner',
        format: AdFormat.BANNER,
        floorCpm: 2.50,
      });
      expect(adUnit.floorCpm).toBe(2.5);
      expect(typeof adUnit.id).toBe('string');
      expect(adUnit.id).toHaveLength(36); // UUID
    });

    it('should use default $0.20 floor CPM when not provided', async () => {
      const adUnit = await inventoryService.createAdUnit(publisherId, testAppId, {
        name: 'Default Banner',
        format: AdFormat.BANNER,
      });
      expect(adUnit.floorCpm).toBe(0.20);
    });

    it('should configure rewarded ad unit with reward metadata', async () => {
      const adUnit = await inventoryService.createAdUnit(publisherId, testAppId, {
        name: 'Rewarded Video',
        format: AdFormat.REWARDED,
        floorCpm: 5.00,
        rewardAmount: 100,
        rewardItem: 'Gems',
      });
      expect(adUnit.format).toBe(AdFormat.REWARDED);
      expect(adUnit.rewardAmount).toBe(100);
      expect(adUnit.rewardItem).toBe('Gems');
      expect(adUnit.floorCpm).toBe(5.0);
    });

    it('should list all ad units for app (minimum 2)', async () => {
      const units = await inventoryService.listAdUnitsForApp(publisherId, testAppId);
      expect(units.length).toBeGreaterThanOrEqual(2);
    });

    it('should not create ad unit for app owned by another publisher', async () => {
      const otherUser = await db.createUser({
        email: 'other@pub2.com', passwordHash: 'hash', fullName: 'Other',
        country: 'IN', role: UserRole.PUBLISHER, verificationStatus: VerificationStatus.UNVERIFIED, mfaEnabled: false,
      });
      await expect(
        inventoryService.createAdUnit(otherUser.id, testAppId, {
          name: 'Stolen Unit', format: AdFormat.BANNER,
        }),
      ).rejects.toThrow('do not own');
    });
  });

  // ============================================================ ROLE-BASED ACCESS CONTROL
  describe('Role-Based Access Control', () => {
    it('publisher cannot create advertiser profile', async () => {
      await expect(
        advertiserService.createProfile(publisherId, {
          companyName: 'X', companyWebsite: 'x.com', businessType: BusinessType.INDIVIDUAL,
          billingAddress: { line1: 'L', city: 'C', postalCode: 'P', country: 'IN' },
          contactEmail: 'x@x.com',
        }),
      ).rejects.toThrow('Only advertisers');
    });

    it('advertiser cannot create publisher profile', async () => {
      await expect(
        publisherService.createProfile(advertiserId, {
          publisherType: PublisherType.INDIVIDUAL,
          contactEmail: 'a@a.com',
        }),
      ).rejects.toThrow('Only publishers');
    });

    it('profile retrieval returns 404 when no profile exists', async () => {
      const freshUser = await db.createUser({
        email: 'fresh@test.com', passwordHash: 'hash', fullName: 'Fresh',
        country: 'IN', role: UserRole.ADVERTISER, verificationStatus: VerificationStatus.UNVERIFIED, mfaEnabled: false,
      });
      await expect(advertiserService.getMyProfile(freshUser.id)).rejects.toThrow('not found');
    });
  });

  // ============================================================ AUDIT LOGS
  describe('Audit Log Verification', () => {
    it('should contain audit events for all major Phase 2 actions', async () => {
      const logs = await db.listAuditLogs(100);
      const actions = new Set(logs.map(l => l.action));
      expect(actions.has('ADVERTISER_PROFILE_CREATED')).toBe(true);
      expect(actions.has('PUBLISHER_PROFILE_CREATED')).toBe(true);
      expect(actions.has('APP_REGISTERED')).toBe(true);
      expect(actions.has('APP_APPROVED')).toBe(true);
      expect(actions.has('WEBSITE_REGISTERED')).toBe(true);
    });

    it('admin verification actions are logged with actor ID', async () => {
      const logs = await db.listAuditLogs(100);
      const adminActions = logs.filter(l => l.actorId === adminId);
      expect(adminActions.length).toBeGreaterThan(0);
      expect(adminActions.some(a => a.action.includes('APPROVED') || a.action.includes('REJECTED'))).toBe(true);
    });
  });
});
