-- =============================================================================
-- ADMOST Migration 004: Privacy Erasure Requests & Mediation Placements
-- =============================================================================

CREATE TABLE IF NOT EXISTS privacy_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR(255) NOT NULL,
  reason TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_privacy_requests_status ON privacy_requests(status);
CREATE INDEX IF NOT EXISTS idx_privacy_requests_email ON privacy_requests(email);

CREATE TABLE IF NOT EXISTS mediation_configs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ad_unit_id UUID NOT NULL REFERENCES ad_units(id) ON DELETE CASCADE,
  publisher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider VARCHAR(40) NOT NULL, -- ADMOB | APPLOVIN_MAX | UNITY_ADS | META_AUDIENCE_NETWORK
  placement_id VARCHAR(255) NOT NULL,
  app_key_or_id VARCHAR(255),
  priority INT NOT NULL DEFAULT 10,
  ecpm_floor NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_mediation_unit_provider UNIQUE(ad_unit_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_mediation_ad_unit ON mediation_configs(ad_unit_id);
CREATE INDEX IF NOT EXISTS idx_mediation_publisher ON mediation_configs(publisher_id);
