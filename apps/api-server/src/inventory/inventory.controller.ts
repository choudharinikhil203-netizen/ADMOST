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
import { InventoryService } from './inventory.service';
import { CreateAppDto } from './dto/create-app.dto';
import { CreateAdUnitDto } from './dto/create-ad-unit.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole, AppStatus } from '@admost/shared-types';

@ApiTags('Inventory (Apps & Ad Units)')
@Controller('api/v1')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  // --------------------------------------------------------------------------
  // PUBLISHER ROUTES
  // --------------------------------------------------------------------------
  @Post('publisher/apps')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'Register an Android app or Website (Supports sideloaded APKs)' })
  async registerApp(
    @CurrentUser('sub') publisherId: string,
    @Body() dto: CreateAppDto
  ) {
    return this.inventoryService.registerApp(publisherId, dto);
  }

  @Get('publisher/apps')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'List all apps registered by the publisher' })
  async listPublisherApps(@CurrentUser('sub') publisherId: string) {
    return this.inventoryService.listPublisherApps(publisherId);
  }

  @Get('publisher/apps/:id')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'Get app details and associated ad units' })
  async getAppDetails(
    @CurrentUser('sub') publisherId: string,
    @Param('id') appId: string
  ) {
    return this.inventoryService.getAppDetails(publisherId, appId);
  }

  @Post('publisher/apps/:id/ad-units')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'Create an ad unit placement for an app (Banner, Interstitial, Rewarded, Native)' })
  async createAdUnit(
    @CurrentUser('sub') publisherId: string,
    @Param('id') appId: string,
    @Body() dto: CreateAdUnitDto
  ) {
    return this.inventoryService.createAdUnit(publisherId, appId, dto);
  }

  @Get('publisher/apps/:id/ad-units')
  @Roles(UserRole.PUBLISHER)
  @ApiOperation({ summary: 'List ad units for an application' })
  async listAdUnits(
    @CurrentUser('sub') publisherId: string,
    @Param('id') appId: string
  ) {
    return this.inventoryService.listAdUnitsForApp(publisherId, appId);
  }

  // --------------------------------------------------------------------------
  // ADMIN ROUTES
  // --------------------------------------------------------------------------
  @Get('admin/apps')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'List all apps across the network (Admin only)' })
  async adminListApps(@Query('status') status?: AppStatus) {
    return this.inventoryService.adminListAllApps(status);
  }

  @Patch('admin/apps/:id/approve')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Approve app for live ad delivery (Admin only)' })
  async adminApproveApp(
    @CurrentUser('sub') adminId: string,
    @Param('id') appId: string
  ) {
    return this.inventoryService.adminApproveApp(adminId, appId);
  }

  @Patch('admin/apps/:id/reject')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Reject app with policy reason (Admin only)' })
  async adminRejectApp(
    @CurrentUser('sub') adminId: string,
    @Param('id') appId: string,
    @Body('reason') reason: string
  ) {
    return this.inventoryService.adminRejectApp(adminId, appId, reason || 'Policy compliance failure');
  }
}
