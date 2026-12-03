import { FraudService } from './fraud.service';
import { RateLimitService } from '../security/rate-limit.service';

describe('FraudService', () => {
  it('blocks automated bot user-agents and records an alert', async () => {
    const db = { recordFraudAlert: jest.fn().mockResolvedValue(undefined) } as any;
    const service = new FraudService(db);

    const curlUa = await service.evaluateTraffic({
      ipHash: 'ip-1',
      userAgent: 'curl/8.4.0',
      eventType: 'IMPRESSION',
    });
    expect(curlUa.isAllowed).toBe(false);
    expect(curlUa.reason).toBe('AUTOMATED_BOT_DETECTED');

    const playwrightUa = await service.evaluateTraffic({
      ipHash: 'ip-2',
      userAgent: 'Mozilla/5.0 Playwright/1.42',
      eventType: 'CLICK',
    });
    expect(playwrightUa.isAllowed).toBe(false);
    expect(db.recordFraudAlert).toHaveBeenCalledTimes(2);
  });

  it('uses RateLimitService for distributed click-spam and impression-velocity protection', async () => {
    const db = { recordFraudAlert: jest.fn().mockResolvedValue(undefined) } as any;
    const rateLimiter = new RateLimitService();
    const service = new FraudService(db, rateLimiter);

    for (let i = 0; i < 10; i++) {
      const ok = await service.evaluateTraffic({
        ipHash: 'ip-click-flood',
        userAgent: 'Mozilla/5.0 (Linux; Android 14)',
        eventType: 'CLICK',
      });
      expect(ok.isAllowed).toBe(true);
    }

    const blocked = await service.evaluateTraffic({
      ipHash: 'ip-click-flood',
      userAgent: 'Mozilla/5.0 (Linux; Android 14)',
      eventType: 'CLICK',
    });
    expect(blocked.isAllowed).toBe(false);
    expect(blocked.reason).toBe('CLICK_SPAM_RATE_LIMIT_EXCEEDED');
  });
});
