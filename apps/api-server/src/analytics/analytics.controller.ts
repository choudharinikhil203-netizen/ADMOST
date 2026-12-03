import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Query,
  UseGuards,
  ServiceUnavailableException
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AnalyticsService } from './analytics.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole, PayoutStatus } from '@admost/shared-types';

@ApiTags('Analytics & Payouts')
@Controller('api/v1')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('publisher/analytics')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'Get publisher revenue, impressions, clicks, CTR, and eCPM' })
  async getPublisherAnalytics(@CurrentUser('sub') publisherId: string) {
    return this.analyticsService.getPublisherAnalytics(publisherId);
  }

  @Get('advertiser/analytics')
  @Roles(UserRole.ADVERTISER)
  @ApiOperation({ summary: 'Get advertiser performance, spend, impressions, and CTR' })
  async getAdvertiserAnalytics(@CurrentUser('sub') advertiserId: string) {
    return this.analyticsService.getAdvertiserAnalytics(advertiserId);
  }

  @Get('admin/analytics/overview')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Global network overview and platform revenue (Admin only)' })
  async getAdminOverview() {
    return this.analyticsService.getGlobalNetworkAnalytics();
  }

  @Post('publisher/payouts')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'Request publisher withdrawal (Minimum $50.00 USD)' })
  async requestPayout(
    @CurrentUser('sub') publisherId: string,
    @Body('amount') amount: number,
    @Body('method') method: string,
    @Body('details') details: Record<string, string>
  ) {
    return this.analyticsService.requestPayout(publisherId, amount, method, details || {});
  }

  @Get('publisher/payouts')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'List publisher payout history and status' })
  async listPublisherPayouts(@CurrentUser('sub') publisherId: string) {
    return this.analyticsService.listPublisherPayouts(publisherId);
  }

  @Get('admin/payouts')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'List all payout requests across the network (Admin only)' })
  async adminListPayouts(@Query('status') status?: PayoutStatus) {
    return this.analyticsService.adminListPayouts(status);
  }

  @Patch('admin/payouts/:id/approve')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Approve and settle payout via bank/wire/UPI (Admin only)' })
  async adminApprovePayout(
    @CurrentUser('sub') _adminId: string,
    @Param('id') _payoutId: string,
    @Body('transactionRef') _transactionRef: string
  ) {
    throw new ServiceUnavailableException('Payout completion is disabled until a payment provider confirms settlement.');
  }

  @Patch('admin/payouts/:id/reject')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Reject payout and return funds to available balance (Admin only)' })
  async adminRejectPayout(
    @CurrentUser('sub') adminId: string,
    @Param('id') payoutId: string,
    @Body('reason') reason: string
  ) {
    return this.analyticsService.adminRejectPayout(adminId, payoutId, reason || 'Invalid payment details');
  }
}
