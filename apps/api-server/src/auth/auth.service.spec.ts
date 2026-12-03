import { AuthService } from './auth.service';
import { DatabaseService } from '../database/database.service';
import { JwtService } from '@nestjs/jwt';
import { UserRole, VerificationStatus } from '@admost/shared-types';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { authenticator } from 'otplib';

describe('AuthService', () => {
  let authService: AuthService;
  let db: DatabaseService;
  let jwtService: JwtService;
  const testDbFile = path.join(os.tmpdir(), `qorvyntara-${process.pid}-auth-service.json`);
  const priorDatabaseFilePath = process.env.DATABASE_FILE_PATH;

  beforeEach(async () => {
    process.env.DATABASE_FILE_PATH = testDbFile;
    if (fs.existsSync(testDbFile)) {
      try {
        fs.unlinkSync(testDbFile);
      } catch {}
    }

    db = new DatabaseService();
    await db.onModuleInit();
    jwtService = new JwtService({ secret: 'test_jwt_secret_key_1234567890!' });
    authService = new AuthService(db, jwtService);
  });

  afterAll(() => {
    if (fs.existsSync(testDbFile)) {
      try {
        fs.unlinkSync(testDbFile);
      } catch {}
    }
    if (priorDatabaseFilePath === undefined) delete process.env.DATABASE_FILE_PATH;
    else process.env.DATABASE_FILE_PATH = priorDatabaseFilePath;
  });

  it('should register a new advertiser account and return tokens', async () => {
    const res = await authService.register({
      email: 'advertiser@admost.com',
      password: 'SecurePassword123!',
      fullName: 'John Advertiser',
      companyName: 'Acme Corp',
      country: 'US',
      role: UserRole.ADVERTISER
    });

    expect(res.user).toBeDefined();
    expect(res.user.email).toBe('advertiser@admost.com');
    expect(res.user.role).toBe(UserRole.ADVERTISER);
    expect(res.user.verificationStatus).toBe(VerificationStatus.UNVERIFIED);
    expect(res.tokens.accessToken).toBeDefined();
    expect(res.tokens.refreshToken).toBeDefined();
  });

  it('should prevent registration with duplicate email address', async () => {
    await authService.register({
      email: 'duplicate@admost.com',
      password: 'SecurePassword123!',
      fullName: 'Original User',
      country: 'IN',
      role: UserRole.PUBLISHER
    });

    await expect(
      authService.register({
        email: 'duplicate@admost.com',
        password: 'AnotherPassword123!',
        fullName: 'Imposter User',
        country: 'IN',
        role: UserRole.PUBLISHER
      })
    ).rejects.toThrow(ConflictException);
  });

  it('should authenticate valid credentials and reject invalid passwords', async () => {
    await authService.register({
      email: 'login.test@admost.com',
      password: 'CorrectPassword123!',
      fullName: 'Login Tester',
      country: 'GB',
      role: UserRole.PUBLISHER
    });

    // Valid login
    const loginRes = await authService.login({
      email: 'login.test@admost.com',
      password: 'CorrectPassword123!'
    });
    expect(loginRes.tokens.accessToken).toBeDefined();

    // Invalid login
    await expect(
      authService.login({
        email: 'login.test@admost.com',
        password: 'WrongPassword999!'
      })
    ).rejects.toThrow(UnauthorizedException);
  });

  it('should setup and verify TOTP MFA successfully', async () => {
    const regRes = await authService.register({
      email: 'mfa.user@admost.com',
      password: 'SecurePassword123!',
      fullName: 'MFA Tester',
      country: 'IN',
      role: UserRole.DEVELOPER
    });

    const setup = await authService.setupMfa(regRes.user.id);
    expect(setup.secret).toBeDefined();
    expect(setup.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(setup.backupCodes).toHaveLength(8);

    // Generate valid TOTP token using the secret
    const validToken = authenticator.generate(setup.secret);

    const verified = await authService.verifyAndActivateMfa(
      regRes.user.id,
      validToken,
      setup.secret,
      setup.backupCodes
    );
    expect(verified).toBe(true);

    const userProfile = await authService.getCurrentUser(regRes.user.id);
    expect(userProfile.mfaEnabled).toBe(true);
  });

  it('should create and list API keys with correct prefix and permissions', async () => {
    const regRes = await authService.register({
      email: 'api.dev@admost.com',
      password: 'SecurePassword123!',
      fullName: 'API Developer',
      country: 'US',
      role: UserRole.PUBLISHER
    });

    const keyRes = await authService.createApiKey(regRes.user.id, {
      name: 'Android SDK Production Key',
      expiresInDays: 90,
      permissions: ['read', 'write', 'ad_request']
    });

    expect(keyRes.rawKey.startsWith('adm_pub_')).toBe(true);
    expect(keyRes.apiKey.name).toBe('Android SDK Production Key');

    const keys = await authService.listApiKeys(regRes.user.id);
    expect(keys).toHaveLength(1);
    expect(keys[0].name).toBe('Android SDK Production Key');

    // Revoke key
    const revoked = await authService.revokeApiKey(regRes.user.id, keyRes.apiKey.id);
    expect(revoked).toBe(true);

    const keysAfter = await authService.listApiKeys(regRes.user.id);
    expect(keysAfter).toHaveLength(0);
  });
});
