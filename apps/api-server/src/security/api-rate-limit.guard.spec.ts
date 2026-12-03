import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { ApiRateLimitGuard } from './api-rate-limit.guard';
import { RateLimitService } from './rate-limit.service';

describe('API rate limiting', () => {
  const previousRedisEnabled = process.env.REDIS_ENABLED;

  beforeEach(() => {
    process.env.REDIS_ENABLED = 'false';
  });

  afterAll(() => {
    if (previousRedisEnabled === undefined) delete process.env.REDIS_ENABLED;
    else process.env.REDIS_ENABLED = previousRedisEnabled;
  });

  it('limits requests in development mode for a fixed window', async () => {
    const limiter = new RateLimitService();
    const first = await limiter.consume('test-key', 2, 60_000);
    const second = await limiter.consume('test-key', 2, 60_000);
    const third = await limiter.consume('test-key', 2, 60_000);

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
    expect(third.remaining).toBe(0);
    expect(third.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('uses a stricter shared bucket for authentication routes and returns rate headers', async () => {
    const consume = jest.fn().mockResolvedValue({
      allowed: false,
      limit: 30,
      remaining: 0,
      resetAt: Date.now() + 30_000,
      retryAfterSeconds: 30,
    });
    const guard = new ApiRateLimitGuard({ consume } as unknown as RateLimitService);
    const response = { setHeader: jest.fn() };
    const request = { path: '/api/v1/auth/login', method: 'POST', ip: '192.0.2.10', socket: {} };
    const context = {
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
    } as unknown as ExecutionContext;

    let thrown: unknown;
    try {
      await guard.canActivate(context);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(HttpException);
    expect((thrown as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(consume).toHaveBeenCalledWith(expect.stringMatching(/^rate:v1:auth:/), 30, 60_000);
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '30');
    expect(response.setHeader).toHaveBeenCalledWith('X-RateLimit-Limit', '30');
  });

  it('does not count CORS preflight or health checks', async () => {
    const consume = jest.fn();
    const guard = new ApiRateLimitGuard({ consume } as unknown as RateLimitService);
    const response = { setHeader: jest.fn() };
    const makeContext = (path: string, method: string) => ({
      switchToHttp: () => ({
        getRequest: () => ({ path, method, ip: '192.0.2.10', socket: {} }),
        getResponse: () => response,
      }),
    } as unknown as ExecutionContext);

    await expect(guard.canActivate(makeContext('/api/v1/ad/request', 'OPTIONS'))).resolves.toBe(true);
    await expect(guard.canActivate(makeContext('/api/v1/health', 'GET'))).resolves.toBe(true);
    expect(consume).not.toHaveBeenCalled();
  });
});
