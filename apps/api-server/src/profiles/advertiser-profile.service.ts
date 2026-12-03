import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { Phase2Repository, AdvertiserProfileRecord } from '../database/database.phase2';
import {
  AdvertiserVerificationStatus,
  UserRole,
  VerificationStatus,
} from '@admost/shared-types';
import { CreateAdvertiserProfileDto, UpdateAdvertiserProfileDto } from './dto/advertiser/advertiser-profile.dto';

@Injectable()
export class AdvertiserProfileService {
  constructor(
    private readonly db: DatabaseService,
    private readonly repo: Phase2Repository,
  ) {}

  async createProfile(userId: string, dto: CreateAdvertiserProfileDto): Promise<AdvertiserProfileRecord> {
    // Guard: check user role
    const user = await this.db.findUserById(userId);
    if (!user) throw new NotFoundException('User not found');
    if (user.role !== UserRole.ADVERTISER) {
      throw new ForbiddenException('Only advertisers can create an advertiser profile');
    }

    // Guard: no duplicate profile
    const existing = await this.repo.findAdvertiserProfileByUserId(userId);
    if (existing) {
      throw new ConflictException('Advertiser profile already exists. Use PUT to update it.');
    }

    const profile = await this.repo.createAdvertiserProfile({
      userId,
      companyName: dto.companyName.trim(),
      companyWebsite: dto.companyWebsite.trim(),
      businessType: dto.businessType,
      taxId: dto.taxId?.trim(),
      billingAddress: dto.billingAddress,
      contactEmail: dto.contactEmail.trim().toLowerCase(),
      contactPhone: dto.contactPhone?.trim(),
    });

    // Mark user as PENDING verification
    await this.db.updateUser(userId, { verificationStatus: VerificationStatus.PENDING });

    await this.db.logAuditEvent({
      actorId: userId,
      action: 'ADVERTISER_PROFILE_CREATED',
      resourceType: 'ADVERTISER_PROFILE',
      resourceId: profile.id,
      changes: { companyName: profile.companyName },
    });

    await this.repo.logVerificationEvent({
      entityId: profile.id,
      entityType: 'ADVERTISER',
      status: 'SUBMITTED',
      metadata: { userId, companyName: profile.companyName },
    });

    return profile;
  }

  async getMyProfile(userId: string): Promise<AdvertiserProfileRecord> {
    const profile = await this.repo.findAdvertiserProfileByUserId(userId);
    if (!profile) throw new NotFoundException('Advertiser profile not found. Please create one first.');
    return profile;
  }

  async updateMyProfile(userId: string, dto: UpdateAdvertiserProfileDto): Promise<AdvertiserProfileRecord> {
    const profile = await this.repo.findAdvertiserProfileByUserId(userId);
    if (!profile) throw new NotFoundException('Advertiser profile not found');

    const updates: Partial<AdvertiserProfileRecord> = {};
    if (dto.companyName) updates.companyName = dto.companyName.trim();
    if (dto.companyWebsite) updates.companyWebsite = dto.companyWebsite.trim();
    if (dto.businessType) updates.businessType = dto.businessType;
    if (dto.taxId !== undefined) updates.taxId = dto.taxId?.trim();
    if (dto.billingAddress) updates.billingAddress = { ...profile.billingAddress, ...dto.billingAddress };
    if (dto.contactEmail) updates.contactEmail = dto.contactEmail.trim().toLowerCase();
    if (dto.contactPhone !== undefined) updates.contactPhone = dto.contactPhone?.trim();

    const updated = await this.repo.updateAdvertiserProfile(profile.id, updates);

    await this.db.logAuditEvent({
      actorId: userId,
      action: 'ADVERTISER_PROFILE_UPDATED',
      resourceType: 'ADVERTISER_PROFILE',
      resourceId: profile.id,
      changes: updates,
    });

    return updated!;
  }

  async getStats(userId: string) {
    const campaigns = await this.db.listCampaignsByAdvertiser(userId);
    const activeCampaigns = campaigns.filter(c => c.status === 'ACTIVE' as any);
    const totalSpend = campaigns.reduce((sum, c) => sum + c.spentTotal, 0);
    return {
      totalCampaigns: campaigns.length,
      activeCampaigns: activeCampaigns.length,
      totalSpend: Number(totalSpend.toFixed(4)),
    };
  }

  // Admin methods
  async adminListProfiles(status?: AdvertiserVerificationStatus): Promise<AdvertiserProfileRecord[]> {
    return this.repo.listAdvertiserProfiles(status);
  }

  async adminVerifyProfile(
    adminId: string,
    profileId: string,
    action: 'APPROVE' | 'REJECT' | 'SUSPEND',
    reason?: string,
  ): Promise<AdvertiserProfileRecord> {
    const profile = await this.repo.findAdvertiserProfileById(profileId);
    if (!profile) throw new NotFoundException('Advertiser profile not found');

    const statusMap = {
      APPROVE: AdvertiserVerificationStatus.VERIFIED,
      REJECT: AdvertiserVerificationStatus.REJECTED,
      SUSPEND: AdvertiserVerificationStatus.SUSPENDED,
    };
    const userStatusMap = {
      APPROVE: VerificationStatus.VERIFIED,
      REJECT: VerificationStatus.REJECTED,
      SUSPEND: VerificationStatus.SUSPENDED,
    };

    const newStatus = statusMap[action];
    if (!newStatus) throw new BadRequestException('Invalid action. Use APPROVE, REJECT or SUSPEND');

    const updated = await this.repo.updateAdvertiserProfile(profileId, {
      verificationStatus: newStatus,
      reviewedBy: adminId,
      reviewedAt: new Date().toISOString(),
      rejectionReason: action !== 'APPROVE' ? reason : undefined,
    });

    await this.db.updateUser(profile.userId, { verificationStatus: userStatusMap[action] });

    await this.db.logAuditEvent({
      actorId: adminId,
      action: `ADVERTISER_PROFILE_${action}D`,
      resourceType: 'ADVERTISER_PROFILE',
      resourceId: profileId,
      changes: { newStatus, reason },
    });

    await this.repo.logVerificationEvent({
      entityId: profileId,
      entityType: 'ADVERTISER',
      status: action === 'APPROVE' ? 'APPROVED' : action === 'REJECT' ? 'REJECTED' : 'SUSPENDED',
      adminId,
      reason,
    });

    return updated!;
  }
}
