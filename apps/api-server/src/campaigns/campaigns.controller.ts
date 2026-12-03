import {
  Controller,
  Post,
  Get,
  Patch,
  Param,
  Body,
  Query,
  UseGuards
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CampaignsService } from './campaigns.service';
import { CreateCampaignDto } from './dto/create-campaign.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole, CampaignStatus } from '@admost/shared-types';

@ApiTags('Campaigns (Advertiser & Admin)')
@Controller('api/v1')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class CampaignsController {
  constructor(private readonly campaignsService: CampaignsService) {}

  // --------------------------------------------------------------------------
  // ADVERTISER ROUTES
  // --------------------------------------------------------------------------
  @Post('advertiser/campaigns')
  @Roles(UserRole.ADVERTISER)
  @ApiOperation({ summary: 'Create a new campaign with targeting and creative assets' })
  async createCampaign(
    @CurrentUser('sub') advertiserId: string,
    @Body() dto: CreateCampaignDto
  ) {
    return this.campaignsService.createCampaign(advertiserId, dto);
  }

  @Get('advertiser/campaigns')
  @Roles(UserRole.ADVERTISER)
  @ApiOperation({ summary: 'List all campaigns for current advertiser' })
  async listAdvertiserCampaigns(@CurrentUser('sub') advertiserId: string) {
    return this.campaignsService.listAdvertiserCampaigns(advertiserId);
  }

  @Get('advertiser/campaigns/:id')
  @Roles(UserRole.ADVERTISER)
  @ApiOperation({ summary: 'Get campaign details by ID' })
  async getCampaign(
    @CurrentUser('sub') advertiserId: string,
    @Param('id') campaignId: string
  ) {
    return this.campaignsService.getCampaignDetails(advertiserId, campaignId);
  }

  @Patch('advertiser/campaigns/:id/status')
  @Roles(UserRole.ADVERTISER)
  @ApiOperation({ summary: 'Pause, resume, or activate campaign' })
  async updateStatus(
    @CurrentUser('sub') advertiserId: string,
    @Param('id') campaignId: string,
    @Body('status') status: CampaignStatus
  ) {
    return this.campaignsService.setCampaignStatus(advertiserId, campaignId, status);
  }

  // --------------------------------------------------------------------------
  // ADMIN ROUTES
  // --------------------------------------------------------------------------
  @Get('admin/campaigns')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'List all campaigns across the network (Admin only)' })
  async adminListCampaigns(@Query('status') status?: CampaignStatus) {
    return this.campaignsService.adminListAllCampaigns(status);
  }

  @Patch('admin/campaigns/:id/approve')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Approve campaign and creative for ad serving (Admin only)' })
  async adminApproveCampaign(
    @CurrentUser('sub') adminId: string,
    @Param('id') campaignId: string
  ) {
    return this.campaignsService.adminApproveCampaign(adminId, campaignId);
  }

  @Patch('admin/campaigns/:id/reject')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Reject campaign with policy explanation (Admin only)' })
  async adminRejectCampaign(
    @CurrentUser('sub') adminId: string,
    @Param('id') campaignId: string,
    @Body('reason') reason: string
  ) {
    return this.campaignsService.adminRejectCampaign(adminId, campaignId, reason || 'Creative does not meet guidelines');
  }
}
