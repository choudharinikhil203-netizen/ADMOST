import {
  Controller,
  Get,
  Post,
  Query,
  Body,
  Res,
  UseGuards,
  HttpCode,
  HttpStatus,
  ServiceUnavailableException,
  BadRequestException
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Response } from 'express';
import { EventsService } from './events.service';
import { Public } from '../auth/decorators/public.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole, LedgerAccountType } from '@admost/shared-types';
import { DatabaseService } from '../database/database.service';

// 1x1 Transparent GIF buffer
const TRANSPARENT_1X1_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

@ApiTags('Events & Ledger Billing')
@Controller('api/v1')
export class EventsController {
  constructor(
    private readonly eventsService: EventsService,
    private readonly db: DatabaseService
  ) {}

  @Public()
  @Get('event/impression')
  @ApiOperation({ summary: 'Track valid ad impression and settle CPM ledger' })
  async trackImpression(@Query('token') token: string, @Res() res: Response) {
    if (!token) {
      return res.status(400).json({ success: false, message: 'Missing token parameter' });
    }
    await this.eventsService.trackImpression(token);
    res.setHeader('Content-Type', 'image/gif');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    return res.status(200).send(TRANSPARENT_1X1_GIF);
  }

  @Public()
  @Get('event/click')
  @ApiOperation({ summary: 'Track ad click, settle CPC ledger, and redirect to landing URL' })
  async trackClick(@Query('token') token: string, @Res() res: Response) {
    if (!token) {
      return res.redirect('https://admost.network');
    }
    const result = await this.eventsService.trackClick(token);
    return res.redirect(result.landingUrl);
  }

  @Public()
  @Get('event/reward')
  @ApiOperation({ summary: 'Validate video reward completion and settle CPV billing' })
  async trackReward(@Query('token') token: string) {
    return this.eventsService.trackReward(token);
  }

  @Public()
  @Get('event/video-start')
  @ApiOperation({ summary: 'Record rewarded-video playback start' })
  async trackVideoStart(@Query('token') token: string) {
    if (!token) throw new BadRequestException('Missing token parameter');
    return this.eventsService.trackVideoStart(token);
  }

  @Public()
  @Get('event/video-complete')
  @ApiOperation({ summary: 'Validate rewarded-video completion and settle CPV billing' })
  async trackVideoComplete(@Query('token') token: string) {
    if (!token) throw new BadRequestException('Missing token parameter');
    return this.eventsService.trackReward(token);
  }

  // --------------------------------------------------------------------------
  // BILLING & FINANCIAL LEDGER
  // --------------------------------------------------------------------------
  @Post('billing/deposit')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADVERTISER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Fund advertiser account balance' })
  async depositFunds() {
    throw new ServiceUnavailableException('Deposits are disabled until a verified payment gateway is configured.');
  }

  @Get('billing/balance')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current user financial account balance' })
  async getBalance(
    @CurrentUser('sub') userId: string,
    @CurrentUser('role') role: UserRole
  ) {
    const accountType =
      role === UserRole.ADVERTISER
        ? LedgerAccountType.ADVERTISER
        : LedgerAccountType.PUBLISHER;
    const account = await this.db.getFinancialAccount(userId, accountType);
    return account;
  }

  @Get('billing/ledger')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get user immutable ledger entries with cryptographic hashes' })
  async getLedger(
    @CurrentUser('sub') userId: string,
    @CurrentUser('role') role: UserRole
  ) {
    const accountType =
      role === UserRole.ADVERTISER
        ? LedgerAccountType.ADVERTISER
        : LedgerAccountType.PUBLISHER;
    return this.eventsService.listAccountLedger(userId, accountType);
  }

  @Get('admin/ledger/audit')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Verify mathematical integrity of the cryptographic hash chain' })
  async auditLedgerIntegrity() {
    return this.db.verifyLedgerIntegrity();
  }
}
