import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  Logger
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { authenticator } from 'otplib';
import * as QRCode from 'qrcode';
import { v4 as uuidv4 } from 'uuid';
import {
  UserRole,
  VerificationStatus,
  UserProfile,
  AuthResponse,
  AuthTokens,
  JwtPayload,
  MfaSetupResponse,
  CreateApiKeyResponse,
  ApiKey
} from '@admost/shared-types';
import { DatabaseService, UserRecord } from '../database/database.service';
import { CryptoUtil } from '../common/utils/crypto.util';
import { loadConfiguration, AppConfig } from '../config/configuration';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { CreateApiKeyDto } from './dto/api-key.dto';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private config: AppConfig;

  constructor(
    private db: DatabaseService,
    private jwtService: JwtService
  ) {
    this.config = loadConfiguration();
  }

  /**
   * Sanitizes user record into safe UserProfile DTO
   */
  private toUserProfile(user: UserRecord): UserProfile {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      companyName: user.companyName,
      websiteUrl: user.websiteUrl,
      country: user.country,
      role: user.role,
      verificationStatus: user.verificationStatus,
      mfaEnabled: user.mfaEnabled,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt
    };
  }

  /**
   * Generates JWT Access & Refresh Token pair
   */
  private async generateTokens(user: UserRecord, mfaAuthenticated: boolean): Promise<AuthTokens> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      verificationStatus: user.verificationStatus,
      mfaAuthenticated
    };

    const accessToken = await this.jwtService.signAsync(payload, {
      secret: this.config.jwt.accessSecret,
      expiresIn: this.config.jwt.accessExpiration
    });

    const refreshToken = await this.jwtService.signAsync(
      { sub: user.id, tokenType: 'refresh' },
      {
        secret: this.config.jwt.refreshSecret,
        expiresIn: this.config.jwt.refreshExpiration
      }
    );

    return {
      accessToken,
      refreshToken,
      expiresIn: 900, // 15 minutes in seconds
      tokenType: 'Bearer'
    };
  }

  /**
   * Registers a new user account (Advertiser, Publisher, Developer)
   */
  async register(dto: RegisterDto): Promise<AuthResponse> {
    const existing = await this.db.findUserByEmail(dto.email);
    if (existing) {
      throw new ConflictException('An account with this email address already exists');
    }

    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(dto.password, salt);

    const user = await this.db.createUser({
      email: dto.email,
      passwordHash,
      fullName: dto.fullName,
      companyName: dto.companyName,
      websiteUrl: dto.websiteUrl,
      country: dto.country.toUpperCase(),
      role: dto.role,
      verificationStatus: VerificationStatus.UNVERIFIED,
      mfaEnabled: false
    });

    await this.db.logAuditEvent({
      actorId: user.id,
      actorEmail: user.email,
      action: 'USER_REGISTERED',
      resourceType: 'USER',
      resourceId: user.id,
      changes: { role: user.role, email: user.email }
    });

    const tokens = await this.generateTokens(user, false);
    return {
      user: this.toUserProfile(user),
      tokens
    };
  }

  /**
   * Authenticates user with email and password
   */
  async login(dto: LoginDto): Promise<AuthResponse> {
    const user = await this.db.findUserByEmail(dto.email);
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // Check account lockout
    if (user.lockoutUntil && new Date(user.lockoutUntil) > new Date()) {
      throw new UnauthorizedException('Account is temporarily locked due to multiple failed login attempts. Please try again later.');
    }

    const passwordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordValid) {
      const attempts = user.failedLoginAttempts + 1;
      const updates: Partial<UserRecord> = { failedLoginAttempts: attempts };
      if (attempts >= 5) {
        updates.lockoutUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString(); // 15 min lock
      }
      await this.db.updateUser(user.id, updates);
      throw new UnauthorizedException('Invalid email or password');
    }

    // Reset failed login attempts
    if (user.failedLoginAttempts > 0) {
      await this.db.updateUser(user.id, { failedLoginAttempts: 0, lockoutUntil: undefined });
    }

    // Mandatory MFA Check for ADMIN or users with MFA enabled
    const mfaRequired = user.mfaEnabled || (user.role === UserRole.ADMIN && this.config.platform.enforceAdminMfa);

    if (mfaRequired) {
      if (dto.mfaCode && user.mfaSecret) {
        const isValidTotp = authenticator.verify({
          token: dto.mfaCode,
          secret: user.mfaSecret
        });

        // Or verify backup code
        let isBackupCode = false;
        if (!isValidTotp && user.mfaBackupCodes) {
          const codeIdx = user.mfaBackupCodes.indexOf(dto.mfaCode);
          if (codeIdx !== -1) {
            isBackupCode = true;
            user.mfaBackupCodes.splice(codeIdx, 1);
            await this.db.updateUser(user.id, { mfaBackupCodes: user.mfaBackupCodes });
          }
        }

        if (!isValidTotp && !isBackupCode) {
          throw new UnauthorizedException('Invalid multi-factor authentication code');
        }

        // Successfully passed MFA
        const tokens = await this.generateTokens(user, true);
        return {
          user: this.toUserProfile(user),
          tokens
        };
      }

      // If user has not configured MFA yet, but is Admin, allow login with pending setup token
      if (!user.mfaSecret) {
        const tokens = await this.generateTokens(user, false);
        return {
          user: this.toUserProfile(user),
          tokens,
          mfaRequired: true
        };
      }

      // MFA required, issue temporary challenge token
      const mfaSessionToken = await this.jwtService.signAsync(
        { sub: user.id, purpose: 'mfa_challenge' },
        { secret: this.config.jwt.accessSecret, expiresIn: '5m' }
      );

      return {
        user: this.toUserProfile(user),
        tokens: {
          accessToken: '',
          refreshToken: '',
          expiresIn: 0,
          tokenType: 'Bearer'
        },
        mfaRequired: true,
        mfaSessionToken
      };
    }

    const tokens = await this.generateTokens(user, false);
    return {
      user: this.toUserProfile(user),
      tokens
    };
  }

  /**
   * Completes MFA challenge with session token
   */
  async completeMfaChallenge(mfaSessionToken: string, totpCode: string): Promise<AuthResponse> {
    let payload: any;
    try {
      payload = await this.jwtService.verifyAsync(mfaSessionToken, {
        secret: this.config.jwt.accessSecret
      });
    } catch {
      throw new UnauthorizedException('MFA session expired or invalid. Please log in again.');
    }

    if (payload.purpose !== 'mfa_challenge') {
      throw new UnauthorizedException('Invalid challenge token');
    }

    const user = await this.db.findUserById(payload.sub);
    if (!user || !user.mfaSecret) {
      throw new UnauthorizedException('User MFA configuration not found');
    }

    const isValidTotp = authenticator.verify({
      token: totpCode,
      secret: user.mfaSecret
    });

    let isBackupCode = false;
    if (!isValidTotp && user.mfaBackupCodes) {
      const codeIdx = user.mfaBackupCodes.indexOf(totpCode);
      if (codeIdx !== -1) {
        isBackupCode = true;
        user.mfaBackupCodes.splice(codeIdx, 1);
        await this.db.updateUser(user.id, { mfaBackupCodes: user.mfaBackupCodes });
      }
    }

    if (!isValidTotp && !isBackupCode) {
      throw new UnauthorizedException('Invalid TOTP authentication code');
    }

    const tokens = await this.generateTokens(user, true);
    return {
      user: this.toUserProfile(user),
      tokens
    };
  }

  /**
   * Generates MFA TOTP setup secret and QR code data URL
   */
  async setupMfa(userId: string): Promise<MfaSetupResponse> {
    const user = await this.db.findUserById(userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    const secret = authenticator.generateSecret();
    const otpAuthUrl = authenticator.keyuri(user.email, 'ADMOST Global Ads', secret);
    const qrCodeDataUrl = await QRCode.toDataURL(otpAuthUrl);

    // Generate 8 random 8-character hex backup codes
    const backupCodes = Array.from({ length: 8 }, () => uuidv4().substring(0, 8).toUpperCase());

    return {
      secret,
      qrCodeDataUrl,
      manualEntryKey: secret,
      backupCodes
    };
  }

  /**
   * Verifies TOTP and permanently activates MFA for user
   */
  async verifyAndActivateMfa(userId: string, token: string, secret?: string, backupCodes?: string[]): Promise<boolean> {
    const user = await this.db.findUserById(userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    const verificationSecret = secret || user.mfaSecret;
    if (!verificationSecret) {
      throw new BadRequestException('MFA secret not provided');
    }

    const isValid = authenticator.verify({
      token,
      secret: verificationSecret
    });

    if (!isValid) {
      throw new BadRequestException('Invalid verification code. Please check your authenticator app.');
    }

    await this.db.updateUser(userId, {
      mfaEnabled: true,
      mfaSecret: verificationSecret,
      mfaBackupCodes: backupCodes || user.mfaBackupCodes || []
    });

    await this.db.logAuditEvent({
      actorId: user.id,
      actorEmail: user.email,
      action: 'MFA_ACTIVATED',
      resourceType: 'USER',
      resourceId: user.id
    });

    return true;
  }

  /**
   * Generates a new API Key for SDK / Developer portal
   */
  async createApiKey(userId: string, dto: CreateApiKeyDto): Promise<CreateApiKeyResponse> {
    const user = await this.db.findUserById(userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    let prefix: 'adm_pub' | 'adm_adv' | 'adm_sec' = 'adm_pub';
    if (user.role === UserRole.ADVERTISER) prefix = 'adm_adv';
    if (user.role === UserRole.ADMIN) prefix = 'adm_sec';

    const { rawKey, keyPrefix, keyHash } = CryptoUtil.generateApiKey(prefix);

    let expiresAt: string | undefined = undefined;
    if (dto.expiresInDays) {
      expiresAt = new Date(Date.now() + dto.expiresInDays * 24 * 60 * 60 * 1000).toISOString();
    }

    const permissions = dto.permissions || ['read', 'write'];

    const apiKey = await this.db.createApiKey({
      userId,
      name: dto.name,
      keyPrefix,
      keyHash,
      permissions,
      expiresAt
    });

    await this.db.logAuditEvent({
      actorId: user.id,
      actorEmail: user.email,
      action: 'API_KEY_CREATED',
      resourceType: 'API_KEY',
      resourceId: apiKey.id,
      changes: { name: dto.name, keyPrefix }
    });

    const apiKeyDto: ApiKey = {
      id: apiKey.id,
      userId: apiKey.userId,
      name: apiKey.name,
      keyPrefix: apiKey.keyPrefix,
      lastUsedAt: apiKey.lastUsedAt,
      expiresAt: apiKey.expiresAt,
      permissions: apiKey.permissions,
      isActive: apiKey.isActive,
      createdAt: apiKey.createdAt
    };

    return {
      apiKey: apiKeyDto,
      rawKey
    };
  }

  async listApiKeys(userId: string): Promise<ApiKey[]> {
    const list = await this.db.listApiKeysByUser(userId);
    return list.map(k => ({
      id: k.id,
      userId: k.userId,
      name: k.name,
      keyPrefix: k.keyPrefix,
      lastUsedAt: k.lastUsedAt,
      expiresAt: k.expiresAt,
      permissions: k.permissions,
      isActive: k.isActive,
      createdAt: k.createdAt
    }));
  }

  async revokeApiKey(userId: string, keyId: string): Promise<boolean> {
    return this.db.revokeApiKey(keyId, userId);
  }

  async getCurrentUser(userId: string): Promise<UserProfile> {
    const user = await this.db.findUserById(userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    return this.toUserProfile(user);
  }
}
