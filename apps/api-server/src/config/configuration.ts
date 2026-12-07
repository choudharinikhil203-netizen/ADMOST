import * as dotenv from 'dotenv';
dotenv.config();

export interface AppConfig {
  port: number;
  nodeEnv: string;
  apiBaseUrl: string;
  jwt: {
    accessSecret: string;
    refreshSecret: string;
    accessExpiration: string;
    refreshExpiration: string;
  };
  eventTokenSecret: string;
  edgeGeoHeaderSecret?: string;
  database: {
    url: string;
    type: 'postgres' | 'sqlite';
  };
  redis: {
    url: string;
    enabled: boolean;
  };
  storage: {
    driver: 'local' | 's3';
    localDir: string;
    cdnBaseUrl?: string;
    s3Endpoint?: string;
    s3Region?: string;
    s3Bucket?: string;
    s3AccessKey?: string;
    s3SecretKey?: string;
    s3AutoCreateBucket: boolean;
    clamavHost?: string;
    clamavPort?: number;
    clamavRequired?: boolean;
  };
  platform: {
    defaultPublisherRevShare: number;
    defaultPlatformCommission: number;
    minimumPayoutThresholdUsd: number;
    defaultFloorCpmUsd: number;
    enforceAdminMfa: boolean;
  };
}

export const loadConfiguration = (): AppConfig => {
  return {
    port: parseInt(process.env.PORT || '4000', 10),
    nodeEnv: process.env.NODE_ENV || 'development',
    apiBaseUrl: process.env.API_BASE_URL || 'http://localhost:4000',
    jwt: {
      accessSecret: process.env.JWT_ACCESS_SECRET || 'admost_dev_jwt_access_secret_2026_super_secure',
      refreshSecret: process.env.JWT_REFRESH_SECRET || 'admost_dev_jwt_refresh_secret_2026_super_secure',
      accessExpiration: process.env.JWT_ACCESS_EXPIRATION || '15m',
      refreshExpiration: process.env.JWT_REFRESH_EXPIRATION || '7d'
    },
    eventTokenSecret: process.env.EVENT_TOKEN_SECRET || 'admost_dev_event_token_secret_hmac_2026',
    edgeGeoHeaderSecret: process.env.EDGE_GEO_HEADER_SECRET,
    database: {
      url: process.env.DATABASE_URL || 'file:./admost_dev.db',
      type: process.env.DATABASE_URL?.startsWith('postgres') ? 'postgres' : 'sqlite'
    },
    redis: {
      url: process.env.REDIS_URL || 'redis://localhost:6379',
      enabled: process.env.REDIS_ENABLED === 'true'
    },
    storage: {
      driver: (process.env.STORAGE_DRIVER as 'local' | 's3') || 'local',
      localDir: process.env.STORAGE_LOCAL_DIR || './uploads',
      cdnBaseUrl: process.env.CDN_BASE_URL || undefined,
      s3Endpoint: process.env.S3_ENDPOINT,
      s3Region: process.env.S3_REGION || 'us-east-1',
      s3Bucket: process.env.S3_BUCKET || 'admost-creatives',
      s3AccessKey: process.env.S3_ACCESS_KEY,
      s3SecretKey: process.env.S3_SECRET_KEY,
      s3AutoCreateBucket: process.env.S3_AUTO_CREATE_BUCKET === 'true',
      clamavHost: process.env.CLAMAV_HOST || undefined,
      clamavPort: parseInt(process.env.CLAMAV_PORT || '3310', 10),
      clamavRequired: process.env.CLAMAV_REQUIRED === 'true',
    },
    platform: {
      defaultPublisherRevShare: parseFloat(process.env.DEFAULT_PUBLISHER_REV_SHARE || '0.70'),
      defaultPlatformCommission: parseFloat(process.env.DEFAULT_PLATFORM_COMMISSION || '0.30'),
      minimumPayoutThresholdUsd: parseFloat(process.env.MINIMUM_PAYOUT_THRESHOLD_USD || '50.00'),
      defaultFloorCpmUsd: parseFloat(process.env.DEFAULT_FLOOR_CPM_USD || '0.20'),
      enforceAdminMfa: process.env.ENFORCE_ADMIN_MFA !== 'false'
    }
  };
};

export const validateProductionConfiguration = (config: AppConfig): void => {
  if (config.nodeEnv !== 'production') return;

  const failures: string[] = [];
  if (config.database.type !== 'postgres') failures.push('DATABASE_URL must use PostgreSQL');
  if (process.env.DATABASE_REQUIRE_SSL === 'true' && !/sslmode=(require|verify-ca|verify-full)/i.test(config.database.url)) {
    failures.push('DATABASE_URL must enforce SSL (sslmode=require or verify-full) when DATABASE_REQUIRE_SSL=true');
  }
  if (!config.redis.enabled) failures.push('REDIS_ENABLED must be true');
  if (!config.redis.url.startsWith('rediss://') && process.env.REDIS_ALLOW_INSECURE_INTERNAL !== 'true') {
    failures.push('REDIS_URL must use TLS (rediss://) in production unless REDIS_ALLOW_INSECURE_INTERNAL=true');
  }
  if (config.storage.driver !== 's3') failures.push('STORAGE_DRIVER must be s3');
  if (!config.storage.s3Bucket || !config.storage.s3AccessKey || !config.storage.s3SecretKey) {
    failures.push('S3_BUCKET, S3_ACCESS_KEY, and S3_SECRET_KEY must be configured');
  }
  if (!config.apiBaseUrl.startsWith('https://')) failures.push('API_BASE_URL must use HTTPS');
  if (config.storage.cdnBaseUrl && !config.storage.cdnBaseUrl.startsWith('https://')) {
    failures.push('CDN_BASE_URL must use HTTPS');
  }
  if (!config.edgeGeoHeaderSecret || config.edgeGeoHeaderSecret.length < 32) {
    failures.push('EDGE_GEO_HEADER_SECRET must secure trusted country headers');
  }

  const forbiddenSecrets = new Set([
    'admost_dev_jwt_access_secret_2026_super_secure',
    'admost_dev_jwt_refresh_secret_2026_super_secure',
    'admost_dev_event_token_secret_hmac_2026',
    'admost_super_secure_jwt_access_secret_key_change_in_production_2026!',
    'admost_super_secure_jwt_refresh_secret_key_change_in_production_2026!',
    'admost_cryptographic_event_token_signing_key_32chars!',
  ]);
  const secrets = [config.jwt.accessSecret, config.jwt.refreshSecret, config.eventTokenSecret];
  if (secrets.some(secret => secret.includes('dev_') || secret.length < 32 || forbiddenSecrets.has(secret))) {
    failures.push('JWT and event-token secrets must be unique production secrets of at least 32 characters');
  }

  if (failures.length) {
    throw new Error(`Unsafe production configuration: ${failures.join('; ')}`);
  }
};
