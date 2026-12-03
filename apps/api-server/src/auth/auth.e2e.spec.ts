import { NestFactory } from '@nestjs/core';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { AppModule } from '../app.module';
import { AllExceptionsFilter } from '../common/filters/http-exception.filter';
import { TransformInterceptor } from '../common/interceptors/transform.interceptor';
import { UserRole } from '@admost/shared-types';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const request = require('supertest');

describe('API Server Integration & Auth E2E', () => {
  let app: INestApplication;
  const testDbFile = path.join(os.tmpdir(), `qorvyntara-${process.pid}-auth-e2e.json`);
  const priorDatabaseFilePath = process.env.DATABASE_FILE_PATH;

  beforeAll(async () => {
    process.env.DATABASE_FILE_PATH = testDbFile;
    if (fs.existsSync(testDbFile)) {
      try {
        fs.unlinkSync(testDbFile);
      } catch {}
    }

    app = await NestFactory.create(AppModule, { logger: false });
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (fs.existsSync(testDbFile)) {
      try {
        fs.unlinkSync(testDbFile);
      } catch {}
    }
    if (priorDatabaseFilePath === undefined) delete process.env.DATABASE_FILE_PATH;
    else process.env.DATABASE_FILE_PATH = priorDatabaseFilePath;
  });

  it('GET /health - should return healthy system status and valid ledger integrity', async () => {
    const res = await request(app.getHttpServer())
      .get('/health')
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('healthy');
    expect(res.body.data.ledger.integrityValid).toBe(true);
  });

  let jwtToken: string;

  it('POST /api/v1/auth/register - should register a new publisher account', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'e2e.publisher@admost.com',
        password: 'Password123!',
        fullName: 'E2E Publisher',
        companyName: 'Admost Studio',
        country: 'IN',
        role: UserRole.PUBLISHER
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe('e2e.publisher@admost.com');
    expect(res.body.data.tokens.accessToken).toBeDefined();

    jwtToken = res.body.data.tokens.accessToken;
  });

  it('POST /api/v1/auth/register - must reject public admin registration', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'e2e.admin-escalation@admost.com',
        password: 'Password123!',
        fullName: 'Untrusted Admin',
        country: 'IN',
        role: UserRole.ADMIN,
      })
      .expect(400);
  });

  it('POST /api/v1/auth/login - should authenticate with valid credentials', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'e2e.publisher@admost.com',
        password: 'Password123!'
      })
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data.tokens.accessToken).toBeDefined();
  });

  it('GET /api/v1/auth/me - should return authenticated user profile', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${jwtToken}`)
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data.email).toBe('e2e.publisher@admost.com');
    expect(res.body.data.role).toBe(UserRole.PUBLISHER);
  });

  it('GET /api/v1/auth/me - should reject request without Bearer token', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .expect(401);
  });

  it('GET /api/v1/privacy/export - should export authenticated account data', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/privacy/export')
      .set('Authorization', `Bearer ${jwtToken}`)
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe('e2e.publisher@admost.com');
    expect(res.body.data.user.passwordHash).toBeUndefined();
  });

  it('POST /api/v1/privacy/erasure-request - should persist a validated request', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/privacy/erasure-request')
      .send({ email: 'e2e.publisher@admost.com', reason: 'Please remove my account data' })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.referenceId).toBeDefined();
    expect(res.body.data.status).toBe('PENDING');
  });

  it('POST /api/v1/auth/api-keys - should generate an API key', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/api-keys')
      .set('Authorization', `Bearer ${jwtToken}`)
      .send({
        name: 'E2E Android SDK Key'
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.rawKey).toMatch(/^adm_pub_/);
    expect(res.body.data.apiKey.name).toBe('E2E Android SDK Key');
  });

  it('GET /api/v1/auth/api-keys - should list generated API keys', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/api-keys')
      .set('Authorization', `Bearer ${jwtToken}`)
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toBe('E2E Android SDK Key');
  });
});
