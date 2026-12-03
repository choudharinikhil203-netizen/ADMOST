-- =============================================================================
-- ADMOST Phase 2 Migration 001: Advertiser & Publisher Profiles
-- Run after Phase 1 schema.sql
-- =============================================================================

-- Enums -----------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE business_type AS ENUM ('INDIVIDUAL','STARTUP','SMB','ENTERPRISE','AGENCY');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE advertiser_verification_status AS ENUM
    ('UNVERIFIED','PENDING','VERIFIED','REJECTED','SUSPENDED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE publisher_type AS ENUM ('INDIVIDUAL','STARTUP','SMB','ENTERPRISE');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE publisher_verification_status AS ENUM
    ('UNVERIFIED','PENDING','VERIFIED','REJECTED','SUSPENDED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE payout_method_type AS ENUM ('BANK_TRANSFER','PAYPAL','UPI','CRYPTO');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE ownership_verification_method AS ENUM ('DNS_TXT','META_TAG','FILE_UPLOAD');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Advertiser profiles ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS advertiser_profiles (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id              UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  company_name         VARCHAR(255) NOT NULL,
  company_website      VARCHAR(500) NOT NULL,
  business_type        business_type NOT NULL DEFAULT 'INDIVIDUAL',
  tax_id               VARCHAR(100),
  billing_address      JSONB NOT NULL DEFAULT '{}'::jsonb,
  contact_email        VARCHAR(255) NOT NULL,
  contact_phone        VARCHAR(50),
  verification_status  advertiser_verification_status NOT NULL DEFAULT 'PENDING',
  verification_documents JSONB DEFAULT '[]'::jsonb,
  reviewed_by          UUID REFERENCES users(id),
  reviewed_at          TIMESTAMPTZ,
  rejection_reason     TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_adv_profiles_user   ON advertiser_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_adv_profiles_status ON advertiser_profiles(verification_status);

-- Publisher profiles ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS publisher_profiles (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id              UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  company_name         VARCHAR(255),
  website              VARCHAR(500),
  publisher_type       publisher_type NOT NULL DEFAULT 'INDIVIDUAL',
  payout_method        payout_method_type,
  payout_details       JSONB DEFAULT '{}'::jsonb,
  tax_id               VARCHAR(100),
  contact_email        VARCHAR(255) NOT NULL,
  verification_status  publisher_verification_status NOT NULL DEFAULT 'PENDING',
  verification_documents JSONB DEFAULT '[]'::jsonb,
  reviewed_by          UUID REFERENCES users(id),
  reviewed_at          TIMESTAMPTZ,
  rejection_reason     TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pub_profiles_user   ON publisher_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_pub_profiles_status ON publisher_profiles(verification_status);

-- Website registrations -------------------------------------------------------
CREATE TABLE IF NOT EXISTS websites (
  id                            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  publisher_id                  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app_id                        UUID REFERENCES apps(id),
  domain                        VARCHAR(255) NOT NULL UNIQUE,
  name                          VARCHAR(255) NOT NULL,
  ownership_verification_method ownership_verification_method NOT NULL DEFAULT 'DNS_TXT',
  challenge_token               VARCHAR(255) NOT NULL,
  challenge_verified            BOOLEAN NOT NULL DEFAULT FALSE,
  category_tags                 TEXT[],
  status                        app_status NOT NULL DEFAULT 'PENDING',
  rejection_reason              TEXT,
  created_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_websites_publisher ON websites(publisher_id);
CREATE INDEX IF NOT EXISTS idx_websites_domain    ON websites(domain);
CREATE INDEX IF NOT EXISTS idx_websites_status    ON websites(status);

-- Verification events (audit trail) -------------------------------------------
CREATE TABLE IF NOT EXISTS verification_events (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  entity_id    UUID NOT NULL,
  entity_type  VARCHAR(50) NOT NULL,
  status       VARCHAR(50) NOT NULL,
  admin_id     UUID REFERENCES users(id),
  reason       TEXT,
  metadata     JSONB DEFAULT '{}'::jsonb,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ver_events_entity ON verification_events(entity_id);
