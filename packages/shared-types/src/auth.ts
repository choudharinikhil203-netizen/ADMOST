export enum UserRole {
  ADMIN = 'ADMIN',
  ADVERTISER = 'ADVERTISER',
  PUBLISHER = 'PUBLISHER',
  DEVELOPER = 'DEVELOPER'
}

export enum VerificationStatus {
  UNVERIFIED = 'UNVERIFIED',
  PENDING = 'PENDING',
  VERIFIED = 'VERIFIED',
  REJECTED = 'REJECTED',
  SUSPENDED = 'SUSPENDED'
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  companyName?: string;
  websiteUrl?: string;
  country: string;
  role: UserRole;
  verificationStatus: VerificationStatus;
  mfaEnabled: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  fullName: string;
  companyName?: string;
  websiteUrl?: string;
  country: string;
  role: UserRole.ADVERTISER | UserRole.PUBLISHER | UserRole.DEVELOPER;
}

export interface LoginRequest {
  email: string;
  password: string;
  mfaCode?: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: 'Bearer';
}

export interface AuthResponse {
  user: UserProfile;
  tokens: AuthTokens;
  mfaRequired?: boolean;
  mfaSessionToken?: string;
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  verificationStatus: VerificationStatus;
  mfaAuthenticated: boolean;
  iat?: number;
  exp?: number;
}

export interface MfaSetupResponse {
  secret: string;
  qrCodeDataUrl: string;
  manualEntryKey: string;
  backupCodes: string[];
}

export interface MfaVerifyRequest {
  token: string;
  secret?: string;
}

export interface ApiKey {
  id: string;
  userId: string;
  name: string;
  keyPrefix: string;
  lastUsedAt?: string;
  expiresAt?: string;
  permissions: string[];
  isActive: boolean;
  createdAt: string;
}

export interface CreateApiKeyRequest {
  name: string;
  expiresInDays?: number;
  permissions?: string[];
}

export interface CreateApiKeyResponse {
  apiKey: ApiKey;
  rawKey: string; // ONLY returned once upon generation
}
