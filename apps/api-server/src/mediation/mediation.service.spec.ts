import { MediationProvider, MediationService } from './mediation.service';

describe('MediationService', () => {
  const envBackup = { ...process.env };

  afterEach(() => {
    process.env = { ...envBackup };
  });

  it('reports missing credentials honestly and excludes unconfigured adapters from active waterfalls', () => {
    delete process.env.ADMOB_APP_ID;
    delete process.env.ADMOB_API_KEY;
    process.env.APPLOVIN_SDK_KEY = 'applovin-real-key';

    const service = new MediationService();
    const statuses = service.getProviderStatuses();
    const admob = statuses.find(s => s.provider === MediationProvider.ADMOB);
    const max = statuses.find(s => s.provider === MediationProvider.APPLOVIN_MAX);

    expect(admob?.configured).toBe(false);
    expect(admob?.missingEnvVars).toEqual(['ADMOB_APP_ID', 'ADMOB_API_KEY']);
    expect(max?.configured).toBe(true);

    service.upsertConfig({
      publisherId: 'pub-1',
      adUnitId: 'unit-1',
      provider: MediationProvider.ADMOB,
      placementId: 'ca-app-pub-123/456',
      ecpmFloor: 5.0,
    });
    service.upsertConfig({
      publisherId: 'pub-1',
      adUnitId: 'unit-1',
      provider: MediationProvider.APPLOVIN_MAX,
      placementId: 'max-zone-1',
      ecpmFloor: 3.5,
    });

    const waterfall = service.resolveActiveWaterfall('unit-1');
    expect(waterfall).toHaveLength(1);
    expect(waterfall[0].provider).toBe(MediationProvider.APPLOVIN_MAX);
  });
});
