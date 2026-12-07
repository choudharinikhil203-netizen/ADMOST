import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { DatabaseService } from '../database/database.service';
import { MediationProvider, MediationService } from './mediation.service';

describe('MediationService', () => {
  const envBackup = { ...process.env };

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...envBackup };
  });

  it('reports missing credentials honestly and excludes unconfigured adapters from active waterfalls', async () => {
    delete process.env.ADMOB_APP_ID;
    delete process.env.ADMOB_API_KEY;
    process.env.APPLOVIN_SDK_KEY = 'applovin-real-key';

    const service = new MediationService();
    const statuses = service.getProviderStatuses();
    expect(statuses).toHaveLength(7);
    const admob = statuses.find(s => s.provider === MediationProvider.ADMOB);
    const max = statuses.find(s => s.provider === MediationProvider.APPLOVIN_MAX);
    const inmobi = statuses.find(s => s.provider === MediationProvider.INMOBI);

    expect(admob?.configured).toBe(false);
    expect(admob?.missingEnvVars).toEqual(['ADMOB_APP_ID', 'ADMOB_API_KEY']);
    expect(inmobi?.configured).toBe(false);
    expect(max?.configured).toBe(true);

    await service.upsertConfig({
      publisherId: 'pub-1',
      adUnitId: 'unit-1',
      provider: MediationProvider.ADMOB,
      placementId: 'ca-app-pub-123/456',
      ecpmFloor: 5.0,
    });
    await service.upsertConfig({
      publisherId: 'pub-1',
      adUnitId: 'unit-1',
      provider: MediationProvider.APPLOVIN_MAX,
      placementId: 'max-zone-1',
      ecpmFloor: 3.5,
    });

    const waterfall = await service.resolveActiveWaterfall('unit-1');
    expect(waterfall).toHaveLength(1);
    expect(waterfall[0].provider).toBe(MediationProvider.APPLOVIN_MAX);
  });

  it('persists mediation_configs in PostgreSQL across independent API instances', async () => {
    process.env.DATABASE_URL = 'postgresql://admost:test@localhost:5432/admost_test';
    process.env.DATABASE_MODE = 'normalized';
    process.env.NODE_ENV = 'development';
    process.env.UNITY_GAME_ID = 'unity-game-123';
    process.env.UNITY_MONETIZATION_KEY = 'unity-secret';

    const storedRows: any[] = [];
    const client = {
      query: jest.fn(async (sql: string, params?: any[]) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
        if (sql.includes('FROM mediation_configs WHERE ad_unit_id = $1 AND provider = $2')) {
          return { rows: storedRows.filter(r => r.ad_unit_id === params?.[0] && r.provider === params?.[1]) };
        }
        if (sql.includes('INSERT INTO mediation_configs')) {
          const row = {
            id: params?.[0],
            ad_unit_id: params?.[1],
            publisher_id: params?.[2],
            provider: params?.[3],
            placement_id: params?.[4],
            app_key_or_id: params?.[5],
            priority: params?.[6],
            ecpm_floor: params?.[7],
            is_enabled: params?.[8],
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          storedRows.push(row);
          return { rows: [row] };
        }
        return { rows: [] };
      }),
      release: jest.fn(),
    };

    (jest.spyOn(Pool.prototype, 'connect') as jest.SpyInstance).mockResolvedValue(client as any);
    (jest.spyOn(Pool.prototype, 'query') as jest.SpyInstance).mockImplementation(async (sql: string, params?: any[]) => {
      if (sql.includes('FROM pg_tables')) {
        return {
          rows: [
            'users', 'api_keys', 'apps', 'ad_units', 'campaigns', 'creatives',
            'financial_accounts', 'ledger_entries', 'payout_requests', 'ad_events',
            'fraud_alerts', 'audit_logs', 'privacy_requests', 'advertiser_profiles',
            'publisher_profiles', 'websites', 'verification_events', 'mediation_configs',
          ].map(tablename => ({ tablename })),
        };
      }
      if (sql.includes('FROM mediation_configs') && sql.includes('publisher_id = $1')) {
        return { rows: storedRows.filter(r => r.publisher_id === params?.[0]) };
      }
      if (sql.includes('FROM mediation_configs') && sql.includes('ad_unit_id = $1 AND is_enabled = TRUE')) {
        return { rows: storedRows.filter(r => r.ad_unit_id === params?.[0] && r.is_enabled) };
      }
      if (sql.includes('DELETE FROM mediation_configs')) {
        const idx = storedRows.findIndex(r => r.id === params?.[0] && r.publisher_id === params?.[1]);
        if (idx === -1) return { rows: [] };
        const [removed] = storedRows.splice(idx, 1);
        return { rows: [{ id: removed.id }] };
      }
      return { rows: [] };
    });
    (jest.spyOn(Pool.prototype, 'end') as jest.SpyInstance).mockResolvedValue(undefined);

    const dbA = new DatabaseService();
    const dbB = new DatabaseService();
    await dbA.onModuleInit();
    await dbB.onModuleInit();

    const mediationA = new MediationService(dbA);
    const mediationB = new MediationService(dbB);

    const created = await mediationA.upsertConfig({
      publisherId: 'pub-1',
      adUnitId: 'unit-pg-1',
      provider: MediationProvider.UNITY_ADS,
      placementId: 'rewardedVideo',
      ecpmFloor: 6.25,
      priority: 1,
    });

    // Instance B immediately sees the persisted configuration
    const listB = await mediationB.listConfigs('pub-1');
    expect(listB).toHaveLength(1);
    expect(listB[0].id).toBe(created.id);
    expect(listB[0].placementId).toBe('rewardedVideo');

    const waterfallB = await mediationB.resolveActiveWaterfall('unit-pg-1');
    expect(waterfallB).toHaveLength(1);
    expect(waterfallB[0].provider).toBe(MediationProvider.UNITY_ADS);

    // Another publisher cannot overwrite or delete it
    await expect(
      mediationB.upsertConfig({
        publisherId: 'pub-2',
        adUnitId: 'unit-pg-1',
        provider: MediationProvider.UNITY_ADS,
        placementId: 'hijack',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(mediationB.deleteConfig(created.id, 'pub-2')).rejects.toThrow(NotFoundException);

    await mediationB.deleteConfig(created.id, 'pub-1');
    await expect(mediationA.listConfigs('pub-1')).resolves.toHaveLength(0);

    await dbA.onModuleDestroy();
    await dbB.onModuleDestroy();
  });
});
