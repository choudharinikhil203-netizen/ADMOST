-- ============================================================================
-- ADMOST - GLOBAL ADVERTISING NETWORK
-- CORE POSTGRESQL PRODUCTION DATABASE SCHEMA
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ENUM TYPES
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('ADMIN', 'ADVERTISER', 'PUBLISHER', 'DEVELOPER');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE verification_status AS ENUM ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE ad_format AS ENUM ('BANNER', 'INTERSTITIAL', 'REWARDED', 'NATIVE');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE pricing_model AS ENUM ('CPM', 'CPC', 'CPV');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE campaign_status AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'PAUSED', 'COMPLETED', 'REJECTED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE creative_status AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE app_platform AS ENUM ('ANDROID', 'IOS', 'WEB');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE app_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE tracking_event_type AS ENUM (
    'ad_request', 'ad_response', 'ad_loaded', 'ad_impression',
    'ad_click', 'ad_reward', 'ad_conversion', 'ad_error'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE ledger_account_type AS ENUM (
    'ADVERTISER', 'PUBLISHER', 'PLATFORM_REVENUE', 'ESCROW_SETTLEMENT', 'PAYMENT_PROCESSOR_FEES'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE entry_type AS ENUM ('DEBIT', 'CREDIT');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE transaction_type AS ENUM (
    'DEPOSIT', 'ADVERTISER_SPEND', 'PUBLISHER_EARNING', 'PLATFORM_COMMISSION',
    'PAYOUT_REQUEST', 'PAYOUT_COMPLETED', 'PAYOUT_FAILED', 'REFUND', 'INVALID_TRAFFIC_ADJUSTMENT'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE payout_status AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'REJECTED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- ----------------------------------------------------------------------------
-- 2. USERS & AUTHENTICATION
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(255) NOT NULL,
  company_name VARCHAR(255),
  website_url VARCHAR(500),
  country VARCHAR(2) NOT NULL DEFAULT 'IN',
  role user_role NOT NULL DEFAULT 'PUBLISHER',
  verification_status verification_status NOT NULL DEFAULT 'UNVERIFIED',
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret VARCHAR(255),
  mfa_backup_codes TEXT[],
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  failed_login_attempts INT NOT NULL DEFAULT 0,
  lockout_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

-- API Keys for programmatic SDK and Developer Portal access
CREATE TABLE IF NOT EXISTS api_keys (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  key_prefix VARCHAR(16) NOT NULL,
  key_hash VARCHAR(255) NOT NULL UNIQUE,
  permissions TEXT[] NOT NULL DEFAULT '{"read", "write"}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON api_keys(key_prefix);
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);

-- ----------------------------------------------------------------------------
-- 3. INVENTORY (APPS & AD UNITS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS apps (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  publisher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  bundle_id VARCHAR(255) NOT NULL, -- e.g. com.example.game
  platform app_platform NOT NULL DEFAULT 'ANDROID',
  store_url TEXT,
  is_sideloaded BOOLEAN NOT NULL DEFAULT FALSE,
  test_mode_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  status app_status NOT NULL DEFAULT 'PENDING',
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_publisher_app UNIQUE(publisher_id, bundle_id, platform)
);

CREATE INDEX IF NOT EXISTS idx_apps_publisher ON apps(publisher_id);
CREATE INDEX IF NOT EXISTS idx_apps_bundle ON apps(bundle_id);

CREATE TABLE IF NOT EXISTS ad_units (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  app_id UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  publisher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  format ad_format NOT NULL,
  floor_cpm NUMERIC(10, 4) NOT NULL DEFAULT 0.1000,
  refresh_interval_seconds INT DEFAULT 30,
  reward_amount INT DEFAULT 1,
  reward_item VARCHAR(100) DEFAULT 'Reward',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ad_units_app ON ad_units(app_id);
CREATE INDEX IF NOT EXISTS idx_ad_units_publisher ON ad_units(publisher_id);

-- ----------------------------------------------------------------------------
-- 4. ADVERTISER CAMPAIGNS & CREATIVES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS campaigns (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  advertiser_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  format ad_format NOT NULL,
  pricing_model pricing_model NOT NULL DEFAULT 'CPM',
  bid_amount NUMERIC(10, 4) NOT NULL, -- in USD
  daily_budget NUMERIC(12, 2) NOT NULL,
  total_budget NUMERIC(12, 2) NOT NULL,
  spent_total NUMERIC(12, 4) NOT NULL DEFAULT 0.0000,
  status campaign_status NOT NULL DEFAULT 'DRAFT',
  pacing VARCHAR(20) NOT NULL DEFAULT 'EVEN',
  targeting JSONB NOT NULL DEFAULT '{}'::jsonb,
  frequency_cap JSONB,
  start_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  end_date TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_campaigns_advertiser ON campaigns(advertiser_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);

CREATE TABLE IF NOT EXISTS creatives (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  asset_url TEXT NOT NULL,
  companion_url TEXT,
  video_duration INT,
  call_to_action VARCHAR(50) NOT NULL DEFAULT 'Install',
  landing_url TEXT NOT NULL,
  width INT,
  height INT,
  mime_type VARCHAR(100) NOT NULL,
  status creative_status NOT NULL DEFAULT 'PENDING_REVIEW',
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_creatives_campaign ON creatives(campaign_id);
CREATE INDEX IF NOT EXISTS idx_creatives_status ON creatives(status);

-- ----------------------------------------------------------------------------
-- 5. IMMUTABLE FINANCIAL LEDGER (CRYPTOGRAPHICALLY HASH-CHAINED)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS financial_accounts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  account_type ledger_account_type NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  available_balance NUMERIC(14, 4) NOT NULL DEFAULT 0.0000,
  pending_balance NUMERIC(14, 4) NOT NULL DEFAULT 0.0000,
  lifetime_earnings NUMERIC(14, 4) NOT NULL DEFAULT 0.0000,
  lifetime_spend NUMERIC(14, 4) NOT NULL DEFAULT 0.0000,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_account_type UNIQUE(user_id, account_type)
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  transaction_id UUID NOT NULL,
  account_id UUID NOT NULL REFERENCES financial_accounts(id),
  account_type ledger_account_type NOT NULL,
  entry_type entry_type NOT NULL,
  amount NUMERIC(14, 4) NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  balance_after NUMERIC(14, 4) NOT NULL,
  reference_id VARCHAR(255) NOT NULL,
  reference_type VARCHAR(50) NOT NULL,
  description TEXT NOT NULL,
  previous_hash VARCHAR(64) NOT NULL,
  entry_hash VARCHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_tx ON ledger_entries(transaction_id);
CREATE INDEX IF NOT EXISTS idx_ledger_account ON ledger_entries(account_id);
CREATE INDEX IF NOT EXISTS idx_ledger_ref ON ledger_entries(reference_id);

CREATE TABLE IF NOT EXISTS payout_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  publisher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2) NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  method VARCHAR(50) NOT NULL,
  details JSONB NOT NULL,
  status payout_status NOT NULL DEFAULT 'PENDING',
  rejection_reason TEXT,
  transaction_ref VARCHAR(255),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_payouts_publisher ON payout_requests(publisher_id);

-- ----------------------------------------------------------------------------
-- 6. AD EVENTS & FRAUD TRACKING
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ad_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ad_id VARCHAR(64) NOT NULL,
  event_type tracking_event_type NOT NULL,
  app_id UUID REFERENCES apps(id),
  ad_unit_id UUID REFERENCES ad_units(id),
  campaign_id UUID REFERENCES campaigns(id),
  creative_id UUID REFERENCES creatives(id),
  publisher_id UUID REFERENCES users(id),
  advertiser_id UUID REFERENCES users(id),
  ip_hash VARCHAR(64) NOT NULL,
  country VARCHAR(2),
  clearing_price NUMERIC(10, 4) DEFAULT 0.0000,
  publisher_share NUMERIC(10, 4) DEFAULT 0.0000,
  platform_fee NUMERIC(10, 4) DEFAULT 0.0000,
  is_valid BOOLEAN NOT NULL DEFAULT TRUE,
  is_test_mode BOOLEAN NOT NULL DEFAULT FALSE,
  fraud_score INT DEFAULT 0,
  nonce VARCHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ad_events_type ON ad_events(event_type);
CREATE INDEX IF NOT EXISTS idx_ad_events_time ON ad_events(created_at);
CREATE INDEX IF NOT EXISTS idx_ad_events_ad_id ON ad_events(ad_id);

CREATE TABLE IF NOT EXISTS fraud_alerts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  rule VARCHAR(100) NOT NULL,
  risk_level VARCHAR(20) NOT NULL,
  publisher_id UUID REFERENCES users(id),
  advertiser_id UUID REFERENCES users(id),
  app_id UUID REFERENCES apps(id),
  ad_unit_id UUID REFERENCES ad_units(id),
  ip_address VARCHAR(45),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_resolved BOOLEAN NOT NULL DEFAULT FALSE,
  action_taken VARCHAR(50),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 7. AUDIT LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  actor_id UUID REFERENCES users(id),
  actor_email VARCHAR(255),
  action VARCHAR(100) NOT NULL,
  resource_type VARCHAR(100) NOT NULL,
  resource_id VARCHAR(255) NOT NULL,
  ip_address VARCHAR(45),
  user_agent TEXT,
  changes JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_time ON audit_logs(created_at);

-- Single-writer snapshot used by the development state repository. Domain and
-- financial records still require normalized transactional repositories before
-- production startup is enabled.
CREATE TABLE IF NOT EXISTS qorvyntara_app_state (
  state_key TEXT PRIMARY KEY CHECK (state_key = 'main'),
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
