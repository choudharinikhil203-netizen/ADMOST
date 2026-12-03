import {
  CanActivate,
  ExecutionContext,
  Injectable,
  HttpException,
  HttpStatus,
  Optional,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { CryptoUtil } from '../common/utils/crypto.util';
import { loadConfiguration } from '../config/configuration';
import { RateLimitService } from './rate-limit.service';
import { MetricsService } from '../health/metrics.service';

interface RoutePolicy {
  group: string;
  limit: number;
  windowMs: number;
}

const WINDOW_MS = 60_000;

@Injectable()
export class ApiRateLimitGuard implements CanActivate {
  private readonly config = loadConfiguration();

  constructor(
    private readonly rateLimiter: RateLimitService,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const routePath = request.path || '';

    if (request.method === 'OPTIONS' || !routePath.startsWith('/api/v1/') || routePath === '/api/v1/health') {
      return true;
    }

    const policy = this.getPolicy(routePath);
    const ipAddress = request.ip || request.socket.remoteAddress || 'unknown';
    const ipKey = CryptoUtil.hashIpAddress(ipAddress, this.config.eventTokenSecret);
    const decision = await this.rateLimiter.consume(`rate:v1:${policy.group}:${ipKey}`, policy.limit, policy.windowMs);

    response.setHeader('X-RateLimit-Limit', String(decision.limit));
    response.setHeader('X-RateLimit-Remaining', String(decision.remaining));
    response.setHeader('X-RateLimit-Reset', String(Math.ceil(decision.resetAt / 1000)));
    if (!decision.allowed) {
      this.metrics?.recordRateLimitRejection(policy.group);
      response.setHeader('Retry-After', String(decision.retryAfterSeconds));
      throw new HttpException('Request rate limit exceeded. Please retry after the indicated delay.', HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }

  private getPolicy(path: string): RoutePolicy {
    if (path.startsWith('/api/v1/auth/')) return { group: 'auth', limit: 30, windowMs: WINDOW_MS };
    if (path.startsWith('/api/v1/creatives/assets')) return { group: 'creative-upload', limit: 30, windowMs: WINDOW_MS };
    if (path.startsWith('/api/v1/ad/')) return { group: 'ad-delivery', limit: 600, windowMs: WINDOW_MS };
    if (path.startsWith('/api/v1/event/')) return { group: 'ad-events', limit: 900, windowMs: WINDOW_MS };
    if (path.startsWith('/api/v1/openrtb/')) return { group: 'openrtb', limit: 600, windowMs: WINDOW_MS };
    return { group: 'api', limit: 300, windowMs: WINDOW_MS };
  }
}
