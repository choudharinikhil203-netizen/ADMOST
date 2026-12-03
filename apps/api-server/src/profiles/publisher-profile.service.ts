import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { resolveTxt } from 'node:dns/promises';
import { DatabaseService } from '../database/database.service';
import { Phase2Repository, PublisherProfileRecord, WebsiteRecord } from '../database/database.phase2';
import {
  PublisherVerificationStatus,
  UserRole,
  VerificationStatus,
  AppPlatform,
  AppStatus,
} from '@admost/shared-types';
import {
  CreatePublisherProfileDto,
  UpdatePublisherProfileDto,
  RegisterWebsiteDto,
} from './dto/publisher/publisher-profile.dto';

@Injectable()
export class PublisherProfileService {
  constructor(
    private readonly db: DatabaseService,
    private readonly repo: Phase2Repository,
  ) {}

  // ------------------------------------------------------------------ Publisher profile CRUD
  async createProfile(userId: string, dto: CreatePublisherProfileDto): Promise<PublisherProfileRecord> {
    const user = await this.db.findUserById(userId);
    if (!user) throw new NotFoundException('User not found');
    if (user.role !== UserRole.PUBLISHER) {
      throw new ForbiddenException('Only publishers can create a publisher profile');
    }

    const existing = await this.repo.findPublisherProfileByUserId(userId);
    if (existing) throw new ConflictException('Publisher profile already exists. Use PATCH to update.');

    const profile = await this.repo.createPublisherProfile({
      userId,
      companyName: dto.companyName?.trim(),
      website: dto.website?.trim(),
      publisherType: dto.publisherType,
      payoutMethod: dto.payoutMethod,
      payoutDetails: dto.payoutDetails,
      taxId: dto.taxId?.trim(),
      contactEmail: dto.contactEmail.trim().toLowerCase(),
    });

    await this.db.updateUser(userId, { verificationStatus: VerificationStatus.PENDING });

    await this.db.logAuditEvent({
      actorId: userId,
      action: 'PUBLISHER_PROFILE_CREATED',
      resourceType: 'PUBLISHER_PROFILE',
      resourceId: profile.id,
      changes: { publisherType: profile.publisherType },
    });

    await this.repo.logVerificationEvent({
      entityId: profile.id,
      entityType: 'PUBLISHER',
      status: 'SUBMITTED',
      metadata: { userId },
    });

    return profile;
  }

  async getMyProfile(userId: string): Promise<PublisherProfileRecord> {
    const profile = await this.repo.findPublisherProfileByUserId(userId);
    if (!profile) throw new NotFoundException('Publisher profile not found. Please create one first.');
    return profile;
  }

  async updateMyProfile(userId: string, dto: UpdatePublisherProfileDto): Promise<PublisherProfileRecord> {
    const profile = await this.repo.findPublisherProfileByUserId(userId);
    if (!profile) throw new NotFoundException('Publisher profile not found');

    const updates: Partial<PublisherProfileRecord> = {};
    if (dto.companyName !== undefined) updates.companyName = dto.companyName?.trim();
    if (dto.website !== undefined) updates.website = dto.website?.trim();
    if (dto.publisherType) updates.publisherType = dto.publisherType;
    if (dto.payoutMethod) updates.payoutMethod = dto.payoutMethod;
    if (dto.payoutDetails) updates.payoutDetails = dto.payoutDetails;
    if (dto.taxId !== undefined) updates.taxId = dto.taxId?.trim();
    if (dto.contactEmail) updates.contactEmail = dto.contactEmail.trim().toLowerCase();

    const updated = await this.repo.updatePublisherProfile(profile.id, updates);

    await this.db.logAuditEvent({
      actorId: userId,
      action: 'PUBLISHER_PROFILE_UPDATED',
      resourceType: 'PUBLISHER_PROFILE',
      resourceId: profile.id,
      changes: updates,
    });

    return updated!;
  }

  async getStats(userId: string) {
    const apps = await this.db.listAppsByPublisher(userId);
    const approvedApps = apps.filter(a => a.status === AppStatus.APPROVED);
    return {
      totalApps: apps.length,
      approvedApps: approvedApps.length,
    };
  }

  // ------------------------------------------------------------------ Website registration
  async registerWebsite(publisherId: string, dto: RegisterWebsiteDto): Promise<WebsiteRecord & { verificationChallenge: object }> {
    const user = await this.db.findUserById(publisherId);
    if (!user) throw new NotFoundException('User not found');

    // Normalize domain
    const domain = dto.domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '');

    // Guard: no duplicate domain in the system
    const existingWebsite = await this.repo.findWebsiteByDomain(domain);
    if (existingWebsite && existingWebsite.publisherId !== publisherId) {
      throw new ConflictException(`Domain "${domain}" is already registered by another publisher.`);
    }
    if (existingWebsite && existingWebsite.publisherId === publisherId) {
      throw new ConflictException(`You have already registered "${domain}". Manage it in your dashboard.`);
    }

    // Also create an App record so ad units can be attached (platform = WEB)
    const appRecord = await this.db.createApp({
      publisherId,
      name: dto.name.trim(),
      bundleId: domain,
      platform: AppPlatform.WEB,
      storeUrl: `https://${domain}`,
      isSideloaded: false,
    });

    const website = await this.repo.createWebsite({
      publisherId,
      appId: appRecord.id,
      domain,
      name: dto.name.trim(),
      ownershipVerificationMethod: dto.ownershipVerificationMethod,
      categoryTags: dto.categoryTags,
    });

    await this.db.logAuditEvent({
      actorId: publisherId,
      action: 'WEBSITE_REGISTERED',
      resourceType: 'WEBSITE',
      resourceId: website.id,
      changes: { domain },
    });

    // Build verification instructions
    const instructions = this.buildVerificationInstructions(website.challengeToken, domain, dto.ownershipVerificationMethod);

    return { ...website, verificationChallenge: instructions };
  }

  private buildVerificationInstructions(token: string, domain: string, method: string) {
    switch (method) {
      case 'DNS_TXT':
        return {
          method: 'DNS_TXT',
          record: { type: 'TXT', host: `_admost-verify.${domain}`, value: token },
          instructions: `Add a TXT record to your DNS with host "_admost-verify.${domain}" and value "${token}". Verification may take up to 24 hours.`,
        };
      case 'META_TAG':
        return {
          method: 'META_TAG',
          tag: `<meta name="admost-verification" content="${token}" />`,
          instructions: `Place the above <meta> tag in the <head> of your homepage at https://${domain}. Then click "Verify Now" in the dashboard.`,
        };
      case 'FILE_UPLOAD':
        return {
          method: 'FILE_UPLOAD',
          fileName: `admost-verify-${token}.txt`,
          content: token,
          url: `https://${domain}/admost-verify-${token}.txt`,
          instructions: `Upload a file named "admost-verify-${token}.txt" containing just "${token}" to the root of your website.`,
        };
      default:
        return { method, token };
    }
  }

  async verifyWebsiteOwnership(publisherId: string, websiteId: string): Promise<WebsiteRecord> {
    const website = await this.repo.findWebsiteById(websiteId);
    if (!website) throw new NotFoundException('Website not found');
    if (website.publisherId !== publisherId) throw new ForbiddenException('Not your website');

    if (website.ownershipVerificationMethod !== 'DNS_TXT') {
      throw new BadRequestException('This deployment supports DNS TXT ownership checks only. Register the website with DNS TXT verification.');
    }

    const recordName = `_admost-verify.${website.domain}`;
    let records: string[][];
    try {
      records = await this.lookupTxt(recordName);
    } catch {
      throw new BadRequestException(`No DNS TXT verification record was found at ${recordName}.`);
    }
    const verified = records.flat().some(value => value.trim() === website.challengeToken);
    if (!verified) {
      throw new BadRequestException(`The DNS TXT record at ${recordName} does not match the verification challenge.`);
    }

    const updated = await this.repo.updateWebsite(websiteId, { challengeVerified: true, status: 'VERIFIED' });

    // Also submit the linked app for admin review
    if (website.appId) {
      await this.db.logAuditEvent({
        actorId: publisherId,
        action: 'WEBSITE_OWNERSHIP_VERIFIED',
        resourceType: 'WEBSITE',
        resourceId: websiteId,
        changes: { domain: website.domain },
      });
    }

    return updated!;
  }

  private lookupTxt(recordName: string): Promise<string[][]> {
    return resolveTxt(recordName);
  }

  async listMyWebsites(publisherId: string): Promise<WebsiteRecord[]> {
    return this.repo.listWebsitesByPublisher(publisherId);
  }

  // ------------------------------------------------------------------ Admin methods
  async adminListProfiles(status?: PublisherVerificationStatus): Promise<PublisherProfileRecord[]> {
    return this.repo.listPublisherProfiles(status);
  }

  async adminVerifyProfile(
    adminId: string,
    profileId: string,
    action: 'APPROVE' | 'REJECT' | 'SUSPEND',
    reason?: string,
  ): Promise<PublisherProfileRecord> {
    const profile = await this.repo.findPublisherProfileById(profileId);
    if (!profile) throw new NotFoundException('Publisher profile not found');

    const statusMap = {
      APPROVE: PublisherVerificationStatus.VERIFIED,
      REJECT: PublisherVerificationStatus.REJECTED,
      SUSPEND: PublisherVerificationStatus.SUSPENDED,
    };
    const userStatusMap = {
      APPROVE: VerificationStatus.VERIFIED,
      REJECT: VerificationStatus.REJECTED,
      SUSPEND: VerificationStatus.SUSPENDED,
    };

    const newStatus = statusMap[action];
    if (!newStatus) throw new BadRequestException('Invalid action');

    const updated = await this.repo.updatePublisherProfile(profileId, {
      verificationStatus: newStatus,
      reviewedBy: adminId,
      reviewedAt: new Date().toISOString(),
      rejectionReason: action !== 'APPROVE' ? reason : undefined,
    });

    await this.db.updateUser(profile.userId, { verificationStatus: userStatusMap[action] });

    await this.db.logAuditEvent({
      actorId: adminId,
      action: `PUBLISHER_PROFILE_${action}D`,
      resourceType: 'PUBLISHER_PROFILE',
      resourceId: profileId,
      changes: { newStatus, reason },
    });

    await this.repo.logVerificationEvent({
      entityId: profileId,
      entityType: 'PUBLISHER',
      status: action === 'APPROVE' ? 'APPROVED' : action === 'REJECT' ? 'REJECTED' : 'SUSPENDED',
      adminId,
      reason,
    });

    return updated!;
  }

  async adminListWebsites(status?: string): Promise<WebsiteRecord[]> {
    return this.repo.listAllWebsites(status);
  }
}
