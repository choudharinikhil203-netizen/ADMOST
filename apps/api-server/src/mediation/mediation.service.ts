import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseService } from '../database/database.service';

export enum MediationProvider {
  ADMOB = 'ADMOB',
  APPLOVIN_MAX = 'APPLOVIN_MAX',
  UNITY_ADS = 'UNITY_ADS',
  META_AUDIENCE_NETWORK = 'META_AUDIENCE_NETWORK',
  MINTEGRAL = 'MINTEGRAL',
  PANGLE = 'PANGLE',
  INMOBI = 'INMOBI',
}

export interface MediationPlacementConfig {
  id: string;
  adUnitId: string;
  publisherId: string;
  provider: MediationProvider;
  placementId: string;
  appKeyOrId?: string;
  priority: number;
  ecpmFloor: number;
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MediationProviderStatus {
  provider: MediationProvider;
  displayName: string;
  configured: boolean;
  requiredEnvVars: string[];
  missingEnvVars: string[];
}

export interface MediationWaterfallEntry {
  provider: MediationProvider;
  placementId: string;
  appKeyOrId?: string;
  priority: number;
  ecpmFloor: number;
  adapterConfigured: boolean;
}

const PROVIDER_ENV_REQUIREMENTS: Record<MediationProvider, { displayName: string; envVars: string[] }> = {
  [MediationProvider.ADMOB]: {
    displayName: 'Google AdMob',
    envVars: ['ADMOB_APP_ID', 'ADMOB_API_KEY'],
  },
  [MediationProvider.APPLOVIN_MAX]: {
    displayName: 'AppLovin MAX',
    envVars: ['APPLOVIN_SDK_KEY'],
  },
  [MediationProvider.UNITY_ADS]: {
    displayName: 'Unity Ads',
    envVars: ['UNITY_GAME_ID', 'UNITY_MONETIZATION_KEY'],
  },
  [MediationProvider.META_AUDIENCE_NETWORK]: {
    displayName: 'Meta Audience Network',
    envVars: ['META_AUDIENCE_APP_ID', 'META_AUDIENCE_APP_SECRET'],
  },
  [MediationProvider.MINTEGRAL]: {
    displayName: 'Mintegral',
    envVars: ['MINTEGRAL_APP_ID', 'MINTEGRAL_APP_KEY'],
  },
  [MediationProvider.PANGLE]: {
    displayName: 'Pangle',
    envVars: ['PANGLE_APP_ID', 'PANGLE_SECURITY_KEY'],
  },
  [MediationProvider.INMOBI]: {
    displayName: 'InMobi',
    envVars: ['INMOBI_ACCOUNT_ID', 'INMOBI_SECRET_KEY'],
  },
};

@Injectable()
export class MediationService {
  private readonly devConfigs = new Map<string, MediationPlacementConfig>();

  constructor(@Optional() private readonly db?: DatabaseService) {}

  getProviderStatuses(): MediationProviderStatus[] {
    return (Object.keys(PROVIDER_ENV_REQUIREMENTS) as MediationProvider[]).map(provider => {
      const meta = PROVIDER_ENV_REQUIREMENTS[provider];
      const missingEnvVars = meta.envVars.filter(key => !process.env[key]?.trim());
      return {
        provider,
        displayName: meta.displayName,
        configured: missingEnvVars.length === 0,
        requiredEnvVars: meta.envVars,
        missingEnvVars,
      };
    });
  }

  isProviderConfigured(provider: MediationProvider): boolean {
    const meta = PROVIDER_ENV_REQUIREMENTS[provider];
    return meta.envVars.every(key => Boolean(process.env[key]?.trim()));
  }

  async upsertConfig(input: {
    publisherId: string;
    adUnitId: string;
    provider: MediationProvider;
    placementId: string;
    appKeyOrId?: string;
    priority?: number;
    ecpmFloor?: number;
    isEnabled?: boolean;
  }): Promise<MediationPlacementConfig> {
    if (!Object.values(MediationProvider).includes(input.provider)) {
      throw new BadRequestException(`Unsupported mediation provider: ${input.provider}`);
    }
    if (!input.placementId?.trim()) {
      throw new BadRequestException('placementId is required for mediation configuration');
    }

    const pg = this.db?.getPostgresRepository();
    if (pg) {
      return pg.upsertMediationConfig(input);
    }

    const existing = Array.from(this.devConfigs.values()).find(
      c => c.adUnitId === input.adUnitId && c.provider === input.provider,
    );
    const now = new Date().toISOString();
    if (existing) {
      if (existing.publisherId !== input.publisherId) {
        throw new BadRequestException('Ad unit mediation config belongs to another publisher');
      }
      existing.placementId = input.placementId.trim();
      existing.appKeyOrId = input.appKeyOrId?.trim() || existing.appKeyOrId;
      existing.priority = input.priority ?? existing.priority;
      existing.ecpmFloor = input.ecpmFloor ?? existing.ecpmFloor;
      existing.isEnabled = input.isEnabled ?? existing.isEnabled;
      existing.updatedAt = now;
      return { ...existing };
    }

    const created: MediationPlacementConfig = {
      id: uuidv4(),
      adUnitId: input.adUnitId,
      publisherId: input.publisherId,
      provider: input.provider,
      placementId: input.placementId.trim(),
      appKeyOrId: input.appKeyOrId?.trim(),
      priority: input.priority ?? 10,
      ecpmFloor: input.ecpmFloor ?? 0,
      isEnabled: input.isEnabled ?? true,
      createdAt: now,
      updatedAt: now,
    };
    this.devConfigs.set(created.id, created);
    return { ...created };
  }

  async listConfigs(publisherId: string, adUnitId?: string): Promise<MediationPlacementConfig[]> {
    const pg = this.db?.getPostgresRepository();
    if (pg) {
      return pg.listMediationConfigs(publisherId, adUnitId);
    }

    return Array.from(this.devConfigs.values())
      .filter(c => c.publisherId === publisherId && (!adUnitId || c.adUnitId === adUnitId))
      .sort((a, b) => b.ecpmFloor - a.ecpmFloor || a.priority - b.priority)
      .map(c => ({ ...c }));
  }

  async deleteConfig(id: string, publisherId: string): Promise<void> {
    const pg = this.db?.getPostgresRepository();
    if (pg) {
      const deleted = await pg.deleteMediationConfig(id, publisherId);
      if (!deleted) {
        throw new NotFoundException('Mediation configuration not found');
      }
      return;
    }

    const existing = this.devConfigs.get(id);
    if (!existing || existing.publisherId !== publisherId) {
      throw new NotFoundException('Mediation configuration not found');
    }
    this.devConfigs.delete(id);
  }

  /**
   * Builds an ordered waterfall of configured external mediation adapters for an ad unit.
   * Unconfigured providers are excluded from active waterfall execution (never simulated).
   */
  async resolveActiveWaterfall(adUnitId: string): Promise<MediationWaterfallEntry[]> {
    const pg = this.db?.getPostgresRepository();
    const configs = pg
      ? await pg.listMediationConfigsByAdUnit(adUnitId)
      : Array.from(this.devConfigs.values())
          .filter(c => c.adUnitId === adUnitId && c.isEnabled)
          .sort((a, b) => b.ecpmFloor - a.ecpmFloor || a.priority - b.priority);

    return configs
      .filter(c => c.isEnabled && this.isProviderConfigured(c.provider))
      .map(c => ({
        provider: c.provider,
        placementId: c.placementId,
        appKeyOrId: c.appKeyOrId,
        priority: c.priority,
        ecpmFloor: c.ecpmFloor,
        adapterConfigured: true,
      }));
  }
}
