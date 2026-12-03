-- =============================================================================
-- ADMOST Phase 2 Migration 002: Ad Unit Floor Price Config & Unique App IDs
-- =============================================================================

-- Add unique App ID column (human-readable prefix + UUID suffix)
ALTER TABLE apps
  ADD COLUMN IF NOT EXISTS app_key VARCHAR(50) UNIQUE;

-- Backfill existing rows
UPDATE apps SET app_key = 'APP-' || SUBSTRING(id::text, 1, 8) WHERE app_key IS NULL;

-- Add floor_cpc column to ad_units for CPC pricing
ALTER TABLE ad_units
  ADD COLUMN IF NOT EXISTS floor_cpc NUMERIC(10,4) NOT NULL DEFAULT 0.0500,
  ADD COLUMN IF NOT EXISTS pricing_model VARCHAR(10) NOT NULL DEFAULT 'CPM',
  ADD COLUMN IF NOT EXISTS test_mode_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- Unique Ad Unit Key (human-readable)
ALTER TABLE ad_units
  ADD COLUMN IF NOT EXISTS ad_unit_key VARCHAR(60) UNIQUE;

UPDATE ad_units SET ad_unit_key = 'AU-' || SUBSTRING(id::text, 1, 8) WHERE ad_unit_key IS NULL;

-- Add sideload metadata columns
ALTER TABLE apps
  ADD COLUMN IF NOT EXISTS apk_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS apk_size_bytes BIGINT,
  ADD COLUMN IF NOT EXISTS package_name VARCHAR(255);
