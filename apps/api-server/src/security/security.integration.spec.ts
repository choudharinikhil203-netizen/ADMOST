import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as request from 'supertest';
import helmet from 'helmet';
import { AppModule } from '../app.module';
import { AllExceptionsFilter } from '../common/filters/http-exception.filter';
import { TransformInterceptor } from '../common/interceptors/transform.interceptor';

describe('Security, Integration & Load Verification', () => {
  let app: INestApplication;
  const testDbFile = path.join(os.tmpdir(), `qorvyntara-${process.pid}-security-int.json`);
  const origDbFile = process.env.DATABASE_FILE_PATH;

  beforeAll(async () => {
    process.env.DATABASE_FILE_PATH = testDbFile;
    if (fs.existsSync(testDbFile)) {
      try { fs.unlinkSync(testDbFile); } catch {}
    }
    app = await NestFactory.create(AppModule, { logger: false });
    app.use(helmet({ contentSecurityPolicy: false }));
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app?.close();
    if (fs.existsSync(testDbFile)) {
      try { fs.unlinkSync(testDbFile); } catch {}
    }
    if (origDbFile === undefined) delete process.env.DATABASE_FILE_PATH;
    else process.env.DATABASE_FILE_PATH = origDbFile;
  });

  it('enforces RBAC, rejects unauthenticated admin access, and sets security + rate-limit headers', async () => {
    const server = app.getHttpServer();

    // Unauthenticated admin access -> 401
    const unauth = await request(server).get('/api/v1/admin/fraud/alerts');
    expect(unauth.status).toBe(401);
    expect(unauth.headers['x-content-type-options']).toBe('nosniff');
    expect(unauth.headers['x-ratelimit-limit']).toBeDefined();

    // Register a publisher and verify 403 on admin route
    const reg = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: `sec-pub-${Date.now()}@example.test`,
        password: 'StrongPassword123!',
        fullName: 'Security Pub',
        country: 'IN',
        role: 'PUBLISHER',
      });
    expect(reg.status).toBe(201);
    const token = reg.body?.data?.tokens?.accessToken;
    expect(token).toBeTruthy();

    const forbidden = await request(server)
      .get('/api/v1/admin/fraud/alerts')
      .set('Authorization', `Bearer ${token}`);
    expect(forbidden.status).toBe(403);

    // Public registration as ADMIN must be rejected
    const adminReg = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: `evil-admin-${Date.now()}@example.test`,
        password: 'StrongPassword123!',
        fullName: 'Evil',
        country: 'US',
        role: 'ADMIN',
      });
    expect(adminReg.status).toBe(400);
  });

  it('handles 40 concurrent requests cleanly and records Prometheus HTTP histograms on /metrics', async () => {
    const server = app.getHttpServer();
    const start = Date.now();
    const responses = await Promise.all(
      Array.from({ length: 40 }, () => request(server).get('/health')),
    );
    const elapsedMs = Date.now() - start;

    expect(responses.every(r => r.status === 200)).toBe(true);
    expect(elapsedMs).toBeLessThan(10_000);

    const metricsRes = await request(server).get('/metrics');
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.text).toContain('qorvyntara_http_requests_total');
    expect(metricsRes.text).toContain('qorvyntara_http_request_duration_ms_bucket');
    expect(metricsRes.text).toContain('qorvyntara_ledger_integrity 1');
  });
});
