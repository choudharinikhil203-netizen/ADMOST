import { AdFormat, AppPlatform, AppStatus } from '@admost/shared-types';
import { AdserverService } from './adserver.service';
import { MediationProvider, MediationService } from '../mediation/mediation.service';

describe('AdserverService Compliance & Mediation Waterfall', () => {
  const envBackup = { ...process.env };

  afterEach(() => {
    process.env = { ...envBackup };
  });

  it('enforces GDPR/DPDP/COPPA non-personalized flags and returns configured mediation waterfall on no-fill', async () => {
    process.env.APPLOVIN_SDK_KEY = 'max-live-key';

    const db = {
      findAppById: jest.fn().mockResolvedValue({
        id: 'app-1',
        publisherId: 'pub-1',
        platform: AppPlatform.ANDROID,
        status: AppStatus.APPROVED,
        testModeEnabled: false,
      }),
      findAdUnitById: jest.fn().mockResolvedValue({
        id: 'unit-1',
        appId: 'app-1',
        publisherId: 'pub-1',
        format: AdFormat.BANNER,
        floorCpm: 0.1,
        isActive: true,
      }),
      listActiveCampaigns: jest.fn().mockResolvedValue([]),
      getFormatEventHistory: jest.fn().mockResolvedValue({ impressions: 0, clicks: 0, rewardedViews: 0 }),
    } as any;

    const mediation = new MediationService();
    await mediation.upsertConfig({
      publisherId: 'pub-1',
      adUnitId: 'unit-1',
      provider: MediationProvider.APPLOVIN_MAX,
      placementId: 'max-banner-1',
      ecpmFloor: 1.5,
    });

    const service = new AdserverService(db, undefined, undefined, mediation);
    const res = await service.processAdRequest({
      appId: 'app-1',
      adUnitId: 'unit-1',
      format: AdFormat.BANNER,
      device: { country: 'IN', ip: '1.2.3.4' },
      consent: { dpdpConsent: false, coppaChildDirected: true },
    });

    expect(res.success).toBe(false);
    expect(res.nonPersonalized).toBe(true);
    expect(res.noFillReason).toBe('MEDIATION_FALLBACK');
    expect(res.mediationWaterfall).toHaveLength(1);
    expect(res.mediationWaterfall?.[0].provider).toBe(MediationProvider.APPLOVIN_MAX);
  });
});
