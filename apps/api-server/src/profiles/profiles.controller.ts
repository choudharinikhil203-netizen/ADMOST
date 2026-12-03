import {
  Controller, Get, Post, Patch, Param, Body, Query, UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AdvertiserProfileService } from './advertiser-profile.service';
import { PublisherProfileService } from './publisher-profile.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole } from '@admost/shared-types';
import { CreateAdvertiserProfileDto, UpdateAdvertiserProfileDto } from './dto/advertiser/advertiser-profile.dto';
import { CreatePublisherProfileDto, UpdatePublisherProfileDto, RegisterWebsiteDto } from './dto/publisher/publisher-profile.dto';
import { AdvertiserVerificationStatus, PublisherVerificationStatus } from '@admost/shared-types';

@ApiTags('Phase 2 - Profiles & Verification')
@Controller('api/v1')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class ProfilesController {
  constructor(
    private readonly advertiserService: AdvertiserProfileService,
    private readonly publisherService: PublisherProfileService,
  ) {}

  // ============================================================ ADVERTISER PROFILE
  @Post('advertiser/profile')
  @Roles(UserRole.ADVERTISER)
  @ApiOperation({ summary: 'Create advertiser business profile & submit for verification' })
  async createAdvertiserProfile(
    @CurrentUser('sub') userId: string,
    @Body() dto: CreateAdvertiserProfileDto,
  ) {
    return this.advertiserService.createProfile(userId, dto);
  }

  @Get('advertiser/profile')
  @Roles(UserRole.ADVERTISER)
  @ApiOperation({ summary: 'Get my advertiser profile' })
  async getAdvertiserProfile(@CurrentUser('sub') userId: string) {
    return this.advertiserService.getMyProfile(userId);
  }

  @Patch('advertiser/profile')
  @Roles(UserRole.ADVERTISER)
  @ApiOperation({ summary: 'Update advertiser profile' })
  async updateAdvertiserProfile(
    @CurrentUser('sub') userId: string,
    @Body() dto: UpdateAdvertiserProfileDto,
  ) {
    return this.advertiserService.updateMyProfile(userId, dto);
  }

  @Get('advertiser/stats')
  @Roles(UserRole.ADVERTISER)
  @ApiOperation({ summary: 'Get advertiser campaign stats' })
  async advertiserStats(@CurrentUser('sub') userId: string) {
    return this.advertiserService.getStats(userId);
  }

  // ============================================================ PUBLISHER PROFILE
  @Post('publisher/profile')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'Create publisher profile & submit for verification' })
  async createPublisherProfile(
    @CurrentUser('sub') userId: string,
    @Body() dto: CreatePublisherProfileDto,
  ) {
    return this.publisherService.createProfile(userId, dto);
  }

  @Get('publisher/profile')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'Get my publisher profile' })
  async getPublisherProfile(@CurrentUser('sub') userId: string) {
    return this.publisherService.getMyProfile(userId);
  }

  @Patch('publisher/profile')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'Update publisher profile' })
  async updatePublisherProfile(
    @CurrentUser('sub') userId: string,
    @Body() dto: UpdatePublisherProfileDto,
  ) {
    return this.publisherService.updateMyProfile(userId, dto);
  }

  @Get('publisher/stats')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'Get publisher app/revenue stats' })
  async publisherStats(@CurrentUser('sub') userId: string) {
    return this.publisherService.getStats(userId);
  }

  // ============================================================ WEBSITE REGISTRATION
  @Post('publisher/websites')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'Register a website and get domain-ownership verification challenge' })
  async registerWebsite(
    @CurrentUser('sub') publisherId: string,
    @Body() dto: RegisterWebsiteDto,
  ) {
    return this.publisherService.registerWebsite(publisherId, dto);
  }

  @Get('publisher/websites')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'List my registered websites' })
  async listWebsites(@CurrentUser('sub') publisherId: string) {
    return this.publisherService.listMyWebsites(publisherId);
  }

  @Post('publisher/websites/:id/verify')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'Trigger domain ownership verification' })
  async verifyWebsite(
    @CurrentUser('sub') publisherId: string,
    @Param('id') websiteId: string,
  ) {
    return this.publisherService.verifyWebsiteOwnership(publisherId, websiteId);
  }

  // ============================================================ ADMIN: ADVERTISER MANAGEMENT
  @Get('admin/advertiser-profiles')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'List all advertiser profiles (Admin)' })
  async adminListAdvertiserProfiles(
    @Query('status') status?: AdvertiserVerificationStatus,
  ) {
    return this.advertiserService.adminListProfiles(status);
  }

  @Patch('admin/advertiser-profiles/:id/review')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Approve / Reject / Suspend advertiser (Admin)' })
  async adminReviewAdvertiser(
    @CurrentUser('sub') adminId: string,
    @Param('id') profileId: string,
    @Body('action') action: 'APPROVE' | 'REJECT' | 'SUSPEND',
    @Body('reason') reason?: string,
  ) {
    return this.advertiserService.adminVerifyProfile(adminId, profileId, action, reason);
  }

  // ============================================================ ADMIN: PUBLISHER MANAGEMENT
  @Get('admin/publisher-profiles')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'List all publisher profiles (Admin)' })
  async adminListPublisherProfiles(
    @Query('status') status?: PublisherVerificationStatus,
  ) {
    return this.publisherService.adminListProfiles(status);
  }

  @Patch('admin/publisher-profiles/:id/review')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Approve / Reject / Suspend publisher (Admin)' })
  async adminReviewPublisher(
    @CurrentUser('sub') adminId: string,
    @Param('id') profileId: string,
    @Body('action') action: 'APPROVE' | 'REJECT' | 'SUSPEND',
    @Body('reason') reason?: string,
  ) {
    return this.publisherService.adminVerifyProfile(adminId, profileId, action, reason);
  }

  @Get('admin/websites')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'List all registered websites (Admin)' })
  async adminListWebsites(@Query('status') status?: string) {
    return this.publisherService.adminListWebsites(status);
  }
}
