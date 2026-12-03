import {
  CallHandler,
  ExecutionContext,
  Global,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { DatabaseService } from '../database/database.service';

const DURATION_BUCKETS_MS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000] as const;

interface HistogramState {
  buckets: number[];
  sum: number;
  count: number;
}

function escapeLabelValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function formatLabels(labels: Record<string, string | number>): string {
  const entries = Object.entries(labels);
  if (entries.length === 0) return '';
  return `{${entries.map(([k, v]) => `${k}="${escapeLabelValue(String(v))}"`).join(',')}}`;
}

@Injectable()
export class MetricsService {
  private readonly httpRequests = new Map<string, { labels: Record<string, string | number>; value: number }>();
  private readonly httpDurations = new Map<string, { labels: Record<string, string>; hist: HistogramState }>();
  private readonly adRequests = new Map<string, { labels: Record<string, string>; value: number }>();
  private readonly fraudBlocks = new Map<string, { labels: Record<string, string>; value: number }>();
  private readonly rateLimitRejections = new Map<string, { labels: Record<string, string>; value: number }>();

  recordHttpRequest(method: string, route: string, statusCode: number, durationMs: number): void {
    const normalizedRoute = route || 'unknown';
    const counterKey = `${method}|${normalizedRoute}|${statusCode}`;
    const existing = this.httpRequests.get(counterKey);
    if (existing) {
      existing.value += 1;
    } else {
      this.httpRequests.set(counterKey, {
        labels: { method, route: normalizedRoute, status: statusCode },
        value: 1,
      });
    }

    const histKey = `${method}|${normalizedRoute}`;
    let entry = this.httpDurations.get(histKey);
    if (!entry) {
      entry = {
        labels: { method, route: normalizedRoute },
        hist: {
          buckets: new Array(DURATION_BUCKETS_MS.length).fill(0),
          sum: 0,
          count: 0,
        },
      };
      this.httpDurations.set(histKey, entry);
    }

    entry.hist.sum += durationMs;
    entry.hist.count += 1;
    for (let i = 0; i < DURATION_BUCKETS_MS.length; i++) {
      if (durationMs <= DURATION_BUCKETS_MS[i]) {
        entry.hist.buckets[i] += 1;
      }
    }
  }

  recordAdRequest(format: string, filled: boolean): void {
    const outcome = filled ? 'fill' : 'no_fill';
    const key = `${format}|${outcome}`;
    const existing = this.adRequests.get(key);
    if (existing) existing.value += 1;
    else this.adRequests.set(key, { labels: { format, outcome }, value: 1 });
  }

  recordFraudBlock(rule: string): void {
    const existing = this.fraudBlocks.get(rule);
    if (existing) existing.value += 1;
    else this.fraudBlocks.set(rule, { labels: { rule }, value: 1 });
  }

  recordRateLimitRejection(group: string): void {
    const existing = this.rateLimitRejections.get(group);
    if (existing) existing.value += 1;
    else this.rateLimitRejections.set(group, { labels: { group }, value: 1 });
  }

  async renderPrometheusMetrics(db: DatabaseService): Promise<string> {
    const counts = await db.getOperationalCounts();
    const ledger = await db.verifyLedgerIntegrity();
    const mem = process.memoryUsage();

    const lines: string[] = [
      '# HELP qorvyntara_users_total Registered user accounts',
      '# TYPE qorvyntara_users_total gauge',
      `qorvyntara_users_total ${counts.users}`,
      '# HELP qorvyntara_apps_total Registered publisher applications',
      '# TYPE qorvyntara_apps_total gauge',
      `qorvyntara_apps_total ${counts.apps}`,
      '# HELP qorvyntara_campaigns_active Active campaigns',
      '# TYPE qorvyntara_campaigns_active gauge',
      `qorvyntara_campaigns_active ${counts.activeCampaigns}`,
      '# HELP qorvyntara_ad_events_total Recorded ad events',
      '# TYPE qorvyntara_ad_events_total counter',
      `qorvyntara_ad_events_total ${counts.adEvents}`,
      '# HELP qorvyntara_fraud_alerts_total Recorded fraud alerts',
      '# TYPE qorvyntara_fraud_alerts_total counter',
      `qorvyntara_fraud_alerts_total ${counts.fraudAlerts}`,
      '# HELP qorvyntara_ledger_entries_total Immutable ledger entries',
      '# TYPE qorvyntara_ledger_entries_total counter',
      `qorvyntara_ledger_entries_total ${counts.ledgerEntries}`,
      '# HELP qorvyntara_ledger_integrity Ledger hash-chain validity',
      '# TYPE qorvyntara_ledger_integrity gauge',
      `qorvyntara_ledger_integrity ${ledger.valid ? 1 : 0}`,
      '# HELP process_resident_memory_bytes Resident memory size in bytes',
      '# TYPE process_resident_memory_bytes gauge',
      `process_resident_memory_bytes ${mem.rss}`,
      '# HELP process_heap_used_bytes Process heap used in bytes',
      '# TYPE process_heap_used_bytes gauge',
      `process_heap_used_bytes ${mem.heapUsed}`,
      '# HELP process_uptime_seconds Process uptime in seconds',
      '# TYPE process_uptime_seconds gauge',
      `process_uptime_seconds ${Math.floor(process.uptime())}`,
    ];

    if (this.httpRequests.size > 0) {
      lines.push('# HELP qorvyntara_http_requests_total Total HTTP requests handled by API server');
      lines.push('# TYPE qorvyntara_http_requests_total counter');
      for (const { labels, value } of this.httpRequests.values()) {
        lines.push(`qorvyntara_http_requests_total${formatLabels(labels)} ${value}`);
      }
    }

    if (this.httpDurations.size > 0) {
      lines.push('# HELP qorvyntara_http_request_duration_ms HTTP request latency in milliseconds');
      lines.push('# TYPE qorvyntara_http_request_duration_ms histogram');
      for (const { labels, hist } of this.httpDurations.values()) {
        for (let i = 0; i < DURATION_BUCKETS_MS.length; i++) {
          lines.push(
            `qorvyntara_http_request_duration_ms_bucket${formatLabels({ ...labels, le: DURATION_BUCKETS_MS[i] })} ${hist.buckets[i]}`,
          );
        }
        lines.push(`qorvyntara_http_request_duration_ms_bucket${formatLabels({ ...labels, le: '+Inf' })} ${hist.count}`);
        lines.push(`qorvyntara_http_request_duration_ms_sum${formatLabels(labels)} ${hist.sum.toFixed(3)}`);
        lines.push(`qorvyntara_http_request_duration_ms_count${formatLabels(labels)} ${hist.count}`);
      }
    }

    if (this.adRequests.size > 0) {
      lines.push('# HELP qorvyntara_ad_requests_total Ad requests processed by format and fill outcome');
      lines.push('# TYPE qorvyntara_ad_requests_total counter');
      for (const { labels, value } of this.adRequests.values()) {
        lines.push(`qorvyntara_ad_requests_total${formatLabels(labels)} ${value}`);
      }
    }

    if (this.fraudBlocks.size > 0) {
      lines.push('# HELP qorvyntara_fraud_blocks_total Blocked invalid traffic events by rule');
      lines.push('# TYPE qorvyntara_fraud_blocks_total counter');
      for (const { labels, value } of this.fraudBlocks.values()) {
        lines.push(`qorvyntara_fraud_blocks_total${formatLabels(labels)} ${value}`);
      }
    }

    if (this.rateLimitRejections.size > 0) {
      lines.push('# HELP qorvyntara_rate_limit_rejections_total Rejected requests due to rate limits');
      lines.push('# TYPE qorvyntara_rate_limit_rejections_total counter');
      for (const { labels, value } of this.rateLimitRejections.values()) {
        lines.push(`qorvyntara_rate_limit_rejections_total${formatLabels(labels)} ${value}`);
      }
    }

    return `${lines.join('\n')}\n`;
  }
}

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();
    const routePath: string = req.route?.path || req.path || 'unknown';
    if (routePath === '/metrics') {
      return next.handle();
    }

    const start = process.hrtime.bigint();
    const record = () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      this.metrics.recordHttpRequest(req.method || 'GET', routePath, res.statusCode || 200, durationMs);
    };

    return next.handle().pipe(
      tap({
        next: record,
        error: record,
      }),
    );
  }
}
