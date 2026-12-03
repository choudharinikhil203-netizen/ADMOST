import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException
} from '@nestjs/common';
import { DatabaseService, CampaignRecord } from '../database/database.service';
import { AdFormat, CampaignStatus, CreativeStatus, LedgerAccountType, PricingModel } from '@admost/shared-types';
import { CreateCampaignDto } from './dto/create-campaign.dto';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class CampaignsService {
  constructor(private db: DatabaseService) {}

  async createCampaign(advertiserId: string, dto: CreateCampaignDto): Promise<CampaignRecord> {
    if (dto.totalBudget < dto.dailyBudget) {
      throw new BadRequestException('Total budget must be greater than or equal to daily budget');
    }
    if (dto.pricingModel === PricingModel.CPV && dto.format !== AdFormat.REWARDED) {
      throw new BadRequestException('CPV bidding is available only for rewarded video campaigns');
    }
    const creativeMimeType = dto.creative.mimeType.trim().toLowerCase();
    if (dto.format === AdFormat.REWARDED && (!dto.creative.videoDuration || creativeMimeType !== 'video/mp4')) {
      throw new BadRequestException('Rewarded video creatives require a video asset and its duration in seconds');
    }
    if (dto.format !== AdFormat.REWARDED && !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(creativeMimeType)) {
      throw new BadRequestException('Banner, interstitial, and native creatives require a PNG, JPEG, WebP, or GIF image');
    }

    const creativeId = uuidv4();
    const now = new Date().toISOString();

    const creativeRecord = {
      id: creativeId,
      campaignId: '', // populated after
      title: dto.creative.title.trim(),
      description: dto.creative.description?.trim(),
      assetUrl: dto.creative.assetUrl.trim(),
      companionUrl: dto.creative.companionUrl?.trim(),
      videoDuration: dto.creative.videoDuration,
      callToAction: dto.creative.callToAction.trim(),
      landingUrl: dto.creative.landingUrl.trim(),
      width: dto.creative.width,
      height: dto.creative.height,
      mimeType: dto.creative.mimeType.trim(),
      status: CreativeStatus.PENDING_REVIEW,
      createdAt: now,
      updatedAt: now
    };

    const campaign = await this.db.createCampaign({
      advertiserId,
      name: dto.name.trim(),
      format: dto.format,
      pricingModel: dto.pricingModel,
      bidAmount: Number(dto.bidAmount.toFixed(4)),
      dailyBudget: Number(dto.dailyBudget.toFixed(2)),
      totalBudget: Number(dto.totalBudget.toFixed(2)),
      pacing: dto.pacing || 'EVEN',
      targeting: dto.targeting || { countries: [], devices: ['MOBILE', 'TABLET'] },
      frequencyCap: dto.frequencyCap,
      startDate: dto.startDate || now,
      endDate: dto.endDate,
      creative: creativeRecord
    });

    creativeRecord.campaignId = campaign.id;

    await this.db.logAuditEvent({
      actorId: advertiserId,
      action: 'CAMPAIGN_CREATED',
      resourceType: 'CAMPAIGN',
      resourceId: campaign.id,
      changes: {
        name: campaign.name,
        format: campaign.format,
        pricingModel: campaign.pricingModel,
        bidAmount: campaign.bidAmount
      }
    });

    return campaign;
  }

  async listAdvertiserCampaigns(advertiserId: string): Promise<CampaignRecord[]> {
    return this.db.listCampaignsByAdvertiser(advertiserId);
  }

  async getCampaignDetails(advertiserId: string, campaignId: string): Promise<CampaignRecord> {
    const campaign = await this.db.findCampaignById(campaignId);
    if (!campaign) {
      throw new NotFoundException(`Campaign with ID ${campaignId} not found`);
    }
    if (campaign.advertiserId !== advertiserId) {
      throw new ForbiddenException('You do not own this campaign');
    }
    return campaign;
  }

  async setCampaignStatus(advertiserId: string, campaignId: string, status: CampaignStatus): Promise<CampaignRecord> {
    const campaign = await this.db.findCampaignById(campaignId);
    if (!campaign) {
      throw new NotFoundException(`Campaign with ID ${campaignId} not found`);
    }
    if (campaign.advertiserId !== advertiserId) {
      throw new ForbiddenException('You do not own this campaign');
    }

    if (status === CampaignStatus.ACTIVE) {
      // Must be approved before activation
      if (campaign.status !== CampaignStatus.PAUSED && campaign.creative?.status !== CreativeStatus.APPROVED) {
        throw new BadRequestException('Campaign cannot be activated until creative is approved by ADMOST Compliance');
      }

      // Check funded account balance
      const account = await this.db.getFinancialAccount(advertiserId, LedgerAccountType.ADVERTISER);
      if (!account || account.availableBalance <= 0) {
        throw new BadRequestException('Campaign cannot be activated with zero available account balance. Please fund your balance.');
      }
    }

    const updated = await this.db.updateCampaign(campaignId, { status });

    await this.db.logAuditEvent({
      actorId: advertiserId,
      action: 'CAMPAIGN_STATUS_CHANGED',
      resourceType: 'CAMPAIGN',
      resourceId: campaignId,
      changes: { oldStatus: campaign.status, newStatus: status }
    });

    return updated!;
  }

  // --------------------------------------------------------------------------
  // ADMIN COMPLIANCE WORKFLOWS
  // --------------------------------------------------------------------------
  async adminListAllCampaigns(status?: CampaignStatus): Promise<CampaignRecord[]> {
    return this.db.listAllCampaigns(status);
  }

  async adminApproveCampaign(adminId: string, campaignId: string): Promise<CampaignRecord> {
    const campaign = await this.db.findCampaignById(campaignId);
    if (!campaign) {
      throw new NotFoundException(`Campaign with ID ${campaignId} not found`);
    }

    // Check account balance to decide whether it goes directly to ACTIVE or APPROVED
    const account = await this.db.getFinancialAccount(campaign.advertiserId, LedgerAccountType.ADVERTISER);
    const hasFunds = account && account.availableBalance > 0;

    const newStatus = hasFunds ? CampaignStatus.ACTIVE : CampaignStatus.PAUSED;

    const creative = campaign.creative
      ? { ...campaign.creative, status: CreativeStatus.APPROVED, updatedAt: new Date().toISOString() }
      : undefined;

    const updated = await this.db.updateCampaign(campaignId, {
      status: newStatus,
      creative
    });

    await this.db.logAuditEvent({
      actorId: adminId,
      action: 'CAMPAIGN_APPROVED',
      resourceType: 'CAMPAIGN',
      resourceId: campaignId,
      changes: { newStatus }
    });

    return updated!;
  }

  async adminRejectCampaign(adminId: string, campaignId: string, reason: string): Promise<CampaignRecord> {
    const campaign = await this.db.findCampaignById(campaignId);
    if (!campaign) {
      throw new NotFoundException(`Campaign with ID ${campaignId} not found`);
    }

    const creative = campaign.creative
      ? { ...campaign.creative, status: CreativeStatus.REJECTED, rejectionReason: reason, updatedAt: new Date().toISOString() }
      : undefined;

    const updated = await this.db.updateCampaign(campaignId, {
      status: CampaignStatus.REJECTED,
      creative
    });

    await this.db.logAuditEvent({
      actorId: adminId,
      action: 'CAMPAIGN_REJECTED',
      resourceType: 'CAMPAIGN',
      resourceId: campaignId,
      changes: { reason }
    });

    return updated!;
  }
}
