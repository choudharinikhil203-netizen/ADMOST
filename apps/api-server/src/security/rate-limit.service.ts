import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createClient } from 'redis';
import { loadConfiguration } from '../config/configuration';

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

interface LocalWindow {
  count: number;
  resetAt: number;
}

const INCREMENT_WINDOW_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return { count, ttl }
`;

@Injectable()
export class RateLimitService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RateLimitService.name);
  private readonly config = loadConfiguration();
  private readonly localWindows = new Map<string, LocalWindow>();
  private client?: ReturnType<typeof createClient>;

  onModuleInit(): void {
    if (!this.config.redis.enabled) return;

    this.client = createClient({
      url: this.config.redis.url,
      socket: {
        connectTimeout: 2000,
        reconnectStrategy: retries => Math.min(250 * Math.max(1, retries), 5000),
      },
    });
    this.client.on('error', error => this.logger.warn(`Redis rate-limit connection error: ${error.message}`));
    void this.client.connect().catch(error => {
      this.logger.error(`Could not connect to Redis rate limiter: ${error.message}`);
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) return;
    if (this.client.isOpen) await this.client.close();
    else this.client.destroy();
  }

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitDecision> {
    if (this.config.redis.enabled) return this.consumeRedis(key, limit, windowMs);
    return this.consumeLocal(key, limit, windowMs);
  }

  private async consumeRedis(key: string, limit: number, windowMs: number): Promise<RateLimitDecision> {
    if (!this.client?.isReady) {
      throw new ServiceUnavailableException('Shared rate limiting is unavailable. Please retry shortly.');
    }
    try {
      const result = await this.client.eval(INCREMENT_WINDOW_SCRIPT, {
        keys: [key],
        arguments: [String(windowMs)],
      }) as number[];
      const count = Number(result[0]);
      const ttl = Math.max(0, Number(result[1]));
      return this.toDecision(count, limit, Date.now() + ttl);
    } catch {
      throw new ServiceUnavailableException('Shared rate limiting is unavailable. Please retry shortly.');
    }
  }

  private consumeLocal(key: string, limit: number, windowMs: number): RateLimitDecision {
    const now = Date.now();
    let window = this.localWindows.get(key);
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + windowMs };
      this.localWindows.set(key, window);
    }
    window.count += 1;

    if (this.localWindows.size > 10000) {
      for (const [entryKey, entry] of this.localWindows) {
        if (entry.resetAt <= now) this.localWindows.delete(entryKey);
      }
      while (this.localWindows.size > 10000) {
        const oldestKey = this.localWindows.keys().next().value;
        if (oldestKey === undefined) break;
        this.localWindows.delete(oldestKey);
      }
    }

    return this.toDecision(window.count, limit, window.resetAt);
  }

  private toDecision(count: number, limit: number, resetAt: number): RateLimitDecision {
    return {
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      resetAt,
      retryAfterSeconds: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)),
    };
  }
}
