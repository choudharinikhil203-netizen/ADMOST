import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException
} from '@nestjs/common';
import { DatabaseService, AppRecord, AdUnitRecord } from '../database/database.service';
import { AppStatus, AdFormat, AppPlatform } from '@admost/shared-types';
import { CreateAppDto } from './dto/create-app.dto';
import { CreateAdUnitDto } from './dto/create-ad-unit.dto';

@Injectable()
export class InventoryService {
  constructor(private db: DatabaseService) {}

  // --------------------------------------------------------------------------
  // APP MANAGEMENT
  // --------------------------------------------------------------------------
  async registerApp(publisherId: string, dto: CreateAppDto): Promise<AppRecord> {
    const existingApps = await this.db.listAppsByPublisher(publisherId);
    const duplicate = existingApps.find(
      a => a.bundleId.toLowerCase() === dto.bundleId.trim().toLowerCase() && a.platform === dto.platform
    );
    if (duplicate) {
      throw new ConflictException(`App with bundle ID "${dto.bundleId}" already registered under your account.`);
    }

    const app = await this.db.createApp({
      publisherId,
      name: dto.name.trim(),
      bundleId: dto.bundleId.trim(),
      platform: dto.platform,
      storeUrl: dto.storeUrl?.trim(),
      isSideloaded: dto.isSideloaded ?? !dto.storeUrl
    });

    await this.db.logAuditEvent({
      actorId: publisherId,
      action: 'APP_REGISTERED',
      resourceType: 'APP',
      resourceId: app.id,
      changes: { name: app.name, bundleId: app.bundleId, platform: app.platform }
    });

    return app;
  }

  async listPublisherApps(publisherId: string): Promise<AppRecord[]> {
    return this.db.listAppsByPublisher(publisherId);
  }

  async getAppDetails(publisherId: string, appId: string): Promise<{ app: AppRecord; adUnits: AdUnitRecord[] }> {
    const app = await this.db.findAppById(appId);
    if (!app) {
      throw new NotFoundException(`App with ID ${appId} not found`);
    }
    if (app.publisherId !== publisherId) {
      throw new ForbiddenException('You do not have access to this application');
    }
    const adUnits = await this.db.listAdUnitsByApp(appId);
    return { app, adUnits };
  }

  // --------------------------------------------------------------------------
  // AD UNIT MANAGEMENT
  // --------------------------------------------------------------------------
  async createAdUnit(publisherId: string, appId: string, dto: CreateAdUnitDto): Promise<AdUnitRecord> {
    const app = await this.db.findAppById(appId);
    if (!app) {
      throw new NotFoundException(`App with ID ${appId} not found`);
    }
    if (app.publisherId !== publisherId) {
      throw new ForbiddenException('You do not own this application');
    }

    const adUnit = await this.db.createAdUnit({
      appId,
      publisherId,
      name: dto.name.trim(),
      format: dto.format,
      floorCpm: dto.floorCpm || 0.20, // Default floor $0.20 CPM
      refreshIntervalSeconds: dto.format === AdFormat.BANNER ? (dto.refreshIntervalSeconds || 30) : undefined,
      rewardAmount: dto.format === AdFormat.REWARDED ? (dto.rewardAmount || 1) : undefined,
      rewardItem: dto.format === AdFormat.REWARDED ? (dto.rewardItem || 'Coins') : undefined
    });

    await this.db.logAuditEvent({
      actorId: publisherId,
      action: 'AD_UNIT_CREATED',
      resourceType: 'AD_UNIT',
      resourceId: adUnit.id,
      changes: { name: adUnit.name, format: adUnit.format, floorCpm: adUnit.floorCpm }
    });

    return adUnit;
  }

  async listAdUnitsForApp(publisherId: string, appId: string): Promise<AdUnitRecord[]> {
    const app = await this.db.findAppById(appId);
    if (!app) {
      throw new NotFoundException(`App with ID ${appId} not found`);
    }
    if (app.publisherId !== publisherId) {
      throw new ForbiddenException('You do not own this application');
    }
    return this.db.listAdUnitsByApp(appId);
  }

  // --------------------------------------------------------------------------
  // ADMIN GOVERNANCE
  // --------------------------------------------------------------------------
  async adminListAllApps(status?: AppStatus): Promise<AppRecord[]> {
    return this.db.listAllApps(status);
  }

  async adminApproveApp(adminId: string, appId: string): Promise<AppRecord> {
    const app = await this.db.findAppById(appId);
    if (!app) {
      throw new NotFoundException(`App with ID ${appId} not found`);
    }

    const updated = await this.db.updateAppStatus(appId, AppStatus.APPROVED);

    await this.db.logAuditEvent({
      actorId: adminId,
      action: 'APP_APPROVED',
      resourceType: 'APP',
      resourceId: appId
    });

    return updated!;
  }

  async adminRejectApp(adminId: string, appId: string, reason: string): Promise<AppRecord> {
    const app = await this.db.findAppById(appId);
    if (!app) {
      throw new NotFoundException(`App with ID ${appId} not found`);
    }

    const updated = await this.db.updateAppStatus(appId, AppStatus.REJECTED, reason);

    await this.db.logAuditEvent({
      actorId: adminId,
      action: 'APP_REJECTED',
      resourceType: 'APP',
      resourceId: appId,
      changes: { reason }
    });

    return updated!;
  }
}
