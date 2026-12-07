import { Injectable, Logger, Optional } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { FraudRiskLevel, FraudDetectionRule } from '@admost/shared-types';
import { RateLimitService } from '../security/rate-limit.service';
import { MetricsService } from '../health/metrics.service';

@Injectable()
export class FraudService {
  private readonly logger = new Logger(FraudService.name);
  private recentClicks: Map<string, number[]> = new Map(); // fallback when RateLimitService is absent
  private recentAlerts: Map<string, number> = new Map();

  constructor(
    private db: DatabaseService,
    @Optional() private readonly rateLimiter?: RateLimitService,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  /**
   * Evaluates incoming ad requests and clicks for invalid traffic patterns
   */
  async evaluateTraffic(params: {
    ipHash: string;
    userAgent: string;
    appId?: string;
    publisherId?: string;
    adUnitId?: string;
    country?: string;
    tokenCountry?: string;
    eventType: 'IMPRESSION' | 'CLICK';
  }): Promise<{ isAllowed: boolean; riskScore: number; reason?: string }> {
    const now = Date.now();
    this.pruneRecentTraffic(now);

    // 1. Bot / Automated Client User-Agent Filter
    const ua = (params.userAgent || '').trim();
    const botPattern = /(bot|spider|crawl|headlesschrome|selenium|puppeteer|playwright|phantomjs|scrapy|python-requests|go-http-client|curl\/|wget\/)/i;
    if (ua && botPattern.test(ua)) {
      this.metrics?.recordFraudBlock(FraudDetectionRule.BOT_USER_AGENT);
      await this.recordAlertOnce(`bot:${params.publisherId || ''}:${params.appId || ''}:${params.ipHash}:${params.eventType}`, {
        rule: FraudDetectionRule.BOT_USER_AGENT,
        riskLevel: FraudRiskLevel.CRITICAL,
        publisherId: params.publisherId,
        appId: params.appId,
        adUnitId: params.adUnitId,
        details: { userAgent: ua || '<empty>', ipHash: params.ipHash, eventType: params.eventType },
        actionTaken: 'BLOCKED'
      });
      return { isAllowed: false, riskScore: 95, reason: 'AUTOMATED_BOT_DETECTED' };
    }

    // 2. Distributed Click Spam / Rapid Bursts (Redis-backed when enabled)
    if (params.eventType === 'CLICK' && params.ipHash) {
      if (this.rateLimiter) {
        const decision = await this.rateLimiter.consume(`fraud:click:${params.ipHash}`, 10, 60_000);
        if (!decision.allowed) {
          this.metrics?.recordFraudBlock(FraudDetectionRule.CLICK_SPAM);
          await this.recordAlertOnce(`click-spam:${params.publisherId || ''}:${params.appId || ''}:${params.ipHash}`, {
            rule: FraudDetectionRule.CLICK_SPAM,
            riskLevel: FraudRiskLevel.HIGH,
            publisherId: params.publisherId,
            appId: params.appId,
            adUnitId: params.adUnitId,
            details: { limitPerMinute: decision.limit, ipHash: params.ipHash },
            actionTaken: 'BLOCKED'
          });
          return { isAllowed: false, riskScore: 85, reason: 'CLICK_SPAM_RATE_LIMIT_EXCEEDED' };
        }
      } else {
        const timestamps = this.recentClicks.get(params.ipHash) || [];
        const windowStart = now - 60000;
        const validTimestamps = timestamps.filter(t => t > windowStart);

        if (validTimestamps.length >= 10) {
          this.metrics?.recordFraudBlock(FraudDetectionRule.CLICK_SPAM);
          await this.recordAlertOnce(`click-spam:${params.publisherId || ''}:${params.appId || ''}:${params.ipHash}`, {
            rule: FraudDetectionRule.CLICK_SPAM,
            riskLevel: FraudRiskLevel.HIGH,
            publisherId: params.publisherId,
            appId: params.appId,
            adUnitId: params.adUnitId,
            details: { clickCountInMinute: validTimestamps.length, ipHash: params.ipHash },
            actionTaken: 'BLOCKED'
          });
          return { isAllowed: false, riskScore: 85, reason: 'CLICK_SPAM_RATE_LIMIT_EXCEEDED' };
        }

        validTimestamps.push(now);
        this.recentClicks.set(params.ipHash, validTimestamps);
      }
    }

    // 3. Distributed Impression Velocity Anomaly
    if (params.eventType === 'IMPRESSION' && params.ipHash && this.rateLimiter) {
      const impDecision = await this.rateLimiter.consume(`fraud:imp:${params.ipHash}`, 120, 60_000);
      if (!impDecision.allowed) {
        this.metrics?.recordFraudBlock(FraudDetectionRule.SUSPICIOUS_IP_BURST);
        await this.recordAlertOnce(`imp-flood:${params.publisherId || ''}:${params.appId || ''}:${params.ipHash}`, {
          rule: FraudDetectionRule.SUSPICIOUS_IP_BURST,
          riskLevel: FraudRiskLevel.HIGH,
          publisherId: params.publisherId,
          appId: params.appId,
          adUnitId: params.adUnitId,
          details: { limitPerMinute: impDecision.limit, ipHash: params.ipHash },
          actionTaken: 'BLOCKED'
        });
        return { isAllowed: false, riskScore: 80, reason: 'IMPRESSION_VELOCITY_EXCEEDED' };
      }
    }

    // 4. Geo Mismatch between Edge Country and Signed Token Country
    if (
      params.country &&
      params.tokenCountry &&
      params.country !== 'ZZ' &&
      params.tokenCountry !== 'ZZ' &&
      params.country.toUpperCase() !== params.tokenCountry.toUpperCase()
    ) {
      this.metrics?.recordFraudBlock(FraudDetectionRule.GEO_MISMATCH);
      await this.recordAlertOnce(`geo-mismatch:${params.publisherId || ''}:${params.appId || ''}:${params.ipHash}`, {
        rule: FraudDetectionRule.GEO_MISMATCH,
        riskLevel: FraudRiskLevel.MEDIUM,
        publisherId: params.publisherId,
        appId: params.appId,
        adUnitId: params.adUnitId,
        details: { requestCountry: params.country, tokenCountry: params.tokenCountry, ipHash: params.ipHash },
        actionTaken: 'BLOCKED'
      });
      return { isAllowed: false, riskScore: 70, reason: 'GEO_MISMATCH_DETECTED' };
    }

    return { isAllowed: true, riskScore: 0 };
  }

  /**
   * Flags unrealistic CTR (> 25% over at least 20 impressions) on non-rewarded placements.
   */
  async evaluateCtrAnomaly(params: {
    publisherId?: string;
    appId?: string;
    adUnitId?: string;
    impressions: number;
    clicks: number;
  }): Promise<{ anomalyDetected: boolean; ctr: number }> {
    const ctr = params.impressions > 0 ? params.clicks / params.impressions : 0;
    if (params.impressions >= 20 && ctr > 0.25) {
      this.metrics?.recordFraudBlock(FraudDetectionRule.UNREALISTIC_CTR);
      await this.recordAlertOnce(`ctr:${params.publisherId || ''}:${params.adUnitId || ''}`, {
        rule: FraudDetectionRule.UNREALISTIC_CTR,
        riskLevel: FraudRiskLevel.HIGH,
        publisherId: params.publisherId,
        appId: params.appId,
        adUnitId: params.adUnitId,
        details: { impressions: params.impressions, clicks: params.clicks, ctr: Number(ctr.toFixed(4)) },
        actionTaken: 'BLOCKED',
      });
      return { anomalyDetected: true, ctr };
    }
    return { anomalyDetected: false, ctr };
  }

  private async recordAlertOnce(
    key: string,
    alert: {
      rule: FraudDetectionRule;
      riskLevel: FraudRiskLevel;
      publisherId?: string;
      appId?: string;
      adUnitId?: string;
      details: Record<string, any>;
      actionTaken: 'BLOCKED';
    },
  ): Promise<void> {
    const now = Date.now();
    const lastAlertAt = this.recentAlerts.get(key);
    if (lastAlertAt !== undefined && now - lastAlertAt < 60000) return;
    this.recentAlerts.set(key, now);
    await this.db.recordFraudAlert(alert);
  }

  private pruneRecentTraffic(now: number): void {
    const windowStart = now - 60000;
    if (this.recentClicks.size >= 1000) {
      for (const [ipHash, timestamps] of this.recentClicks) {
        const recent = timestamps.filter(timestamp => timestamp > windowStart);
        if (recent.length === 0) this.recentClicks.delete(ipHash);
        else this.recentClicks.set(ipHash, recent);
      }
    }
    if (this.recentAlerts.size >= 1000) {
      for (const [key, timestamp] of this.recentAlerts) {
        if (timestamp <= windowStart) this.recentAlerts.delete(key);
      }
    }
  }

  async listFraudAlerts() {
    return this.db.listFraudAlerts();
  }

  async createPrivacyRequest(email: string, reason?: string) {
    return this.db.createPrivacyRequest(email, reason);
  }

  async exportUserData(userId: string) {
    return this.db.exportUserData(userId);
  }

  async listPrivacyRequests(status?: 'PENDING' | 'COMPLETED' | 'REJECTED') {
    return this.db.listPrivacyRequests(status);
  }

  async completePrivacyRequest(requestId: string, adminId: string) {
    const request = await this.db.completePrivacyRequest(requestId);
    if (!request) return null;
    await this.db.logAuditEvent({
      actorId: adminId,
      action: 'PRIVACY_ERASURE_COMPLETED',
      resourceType: 'PRIVACY_REQUEST',
      resourceId: requestId,
      changes: { email: request.email, status: request.status },
    });
    return request;
  }
}
