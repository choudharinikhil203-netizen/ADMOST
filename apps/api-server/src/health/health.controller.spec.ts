import { HealthController } from './health.controller';
import { MetricsService } from './metrics.service';

describe('HealthController & Prometheus Metrics', () => {
  it('renders Prometheus 0.0.4 metrics with operational gauges, runtime stats, HTTP histograms, and ad/fraud counters', async () => {
    const db = {
      getOperationalCounts: jest.fn().mockResolvedValue({
        users: 4,
        apps: 2,
        activeCampaigns: 3,
        adEvents: 150,
        fraudAlerts: 1,
        ledgerEntries: 12,
      }),
      verifyLedgerIntegrity: jest.fn().mockResolvedValue({ valid: true, inspectedCount: 12 }),
    } as any;

    const metrics = new MetricsService();
    metrics.recordHttpRequest('POST', '/api/v1/ad/request', 200, 12.5);
    metrics.recordAdRequest('BANNER', true);
    metrics.recordAdRequest('REWARDED', false);
    metrics.recordFraudBlock('BOT_USER_AGENT');
    metrics.recordRateLimitRejection('adDelivery');

    const controller = new HealthController(db, metrics);
    const send = jest.fn();
    const type = jest.fn().mockReturnValue({ send });
    await controller.getMetrics({ type } as any);

    expect(type).toHaveBeenCalledWith('text/plain; version=0.0.4; charset=utf-8');
    const body = send.mock.calls[0][0] as string;
    expect(body).toContain('# TYPE qorvyntara_users_total gauge');
    expect(body).toContain('qorvyntara_users_total 4');
    expect(body).toContain('qorvyntara_ledger_integrity 1');
    expect(body).toContain('process_resident_memory_bytes ');
    expect(body).toContain('qorvyntara_http_requests_total{method="POST",route="/api/v1/ad/request",status="200"} 1');
    expect(body).toContain('qorvyntara_http_request_duration_ms_bucket{method="POST",route="/api/v1/ad/request",le="25"} 1');
    expect(body).toContain('qorvyntara_http_request_duration_ms_count{method="POST",route="/api/v1/ad/request"} 1');
    expect(body).toContain('qorvyntara_ad_requests_total{format="BANNER",outcome="fill"} 1');
    expect(body).toContain('qorvyntara_ad_requests_total{format="REWARDED",outcome="no_fill"} 1');
    expect(body).toContain('qorvyntara_fraud_blocks_total{rule="BOT_USER_AGENT"} 1');
    expect(body).toContain('qorvyntara_rate_limit_rejections_total{group="adDelivery"} 1');
  });
});
