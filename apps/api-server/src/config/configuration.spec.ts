import * as fs from 'node:fs';
import * as path from 'node:path';
import { AppConfig, validateProductionConfiguration } from './configuration';

const productionConfig = (): AppConfig => ({
  port: 4000,
  nodeEnv: 'production',
  apiBaseUrl: 'https://api.qorvyntara.example',
  jwt: {
    accessSecret: 'a'.repeat(32),
    refreshSecret: 'b'.repeat(32),
    accessExpiration: '15m',
    refreshExpiration: '7d',
  },
  eventTokenSecret: 'c'.repeat(32),
  edgeGeoHeaderSecret: 'd'.repeat(32),
  database: { url: 'postgresql://user:pass@db:5432/qorvyntara', type: 'postgres' },
  redis: { url: 'rediss://cache:6379', enabled: true },
  storage: {
    driver: 's3', localDir: './uploads', s3Endpoint: 'https://storage.example', s3Region: 'us-east-1',
    s3Bucket: 'qorvyntara-creatives', s3AccessKey: 'access-key', s3SecretKey: 'secret-key', s3AutoCreateBucket: false,
  },
  platform: {
    defaultPublisherRevShare: 0.7, defaultPlatformCommission: 0.3, minimumPayoutThresholdUsd: 50,
    defaultFloorCpmUsd: 0.2, enforceAdminMfa: true,
  },
});

describe('validateProductionConfiguration', () => {
  it('accepts a complete production configuration', () => {
    expect(() => validateProductionConfiguration(productionConfig())).not.toThrow();
  });

  it('rejects unsafe or incomplete production settings', () => {
    const config = productionConfig();
    config.apiBaseUrl = 'http://localhost:4000';
    config.redis.enabled = false;
    config.storage.driver = 'local';
    config.jwt.accessSecret = 'admost_dev_jwt_access_secret';
    expect(() => validateProductionConfiguration(config)).toThrow('Unsafe production configuration');
  });

  it('rejects documented sample secrets in production', () => {
    const config = productionConfig();
    config.eventTokenSecret = 'admost_cryptographic_event_token_signing_key_32chars!';
    expect(() => validateProductionConfiguration(config)).toThrow('Unsafe production configuration');
  });

  it('rejects non-TLS Redis, non-HTTPS CDN_BASE_URL, and unencrypted DB when DATABASE_REQUIRE_SSL=true', () => {
    const priorRequireSsl = process.env.DATABASE_REQUIRE_SSL;
    process.env.DATABASE_REQUIRE_SSL = 'true';
    try {
      const config = productionConfig();
      config.redis.url = 'redis://cache:6379';
      config.storage.cdnBaseUrl = 'http://cdn.admost.example';
      expect(() => validateProductionConfiguration(config)).toThrow('rediss://');
    } finally {
      if (priorRequireSsl === undefined) delete process.env.DATABASE_REQUIRE_SSL;
      else process.env.DATABASE_REQUIRE_SSL = priorRequireSsl;
    }
  });

  it('uses public Alpine MinIO image without obsolete version key and passes CI secrets at job level', () => {
    const repoRoot = path.resolve(__dirname, '../../../..');
    const compose = fs.readFileSync(path.join(repoRoot, 'infrastructure/docker/docker-compose.yml'), 'utf8');
    const workflow = fs.readFileSync(path.join(repoRoot, '.github/workflows/live-integration.yml'), 'utf8');

    expect(compose).not.toMatch(/^version:/m);
    expect(compose).not.toContain('image: minio/minio:');
    expect(compose).toContain('image: alpine/minio:RELEASE.2025-10-15T17-29-55Z');
    expect(compose).toContain('${JWT_REFRESH_SECRET:?');
    expect(workflow).toMatch(/runs-on:\s*ubuntu-latest\s*\r?\n\s*env:\s*[\s\S]*JWT_REFRESH_SECRET:/);
  });
});
