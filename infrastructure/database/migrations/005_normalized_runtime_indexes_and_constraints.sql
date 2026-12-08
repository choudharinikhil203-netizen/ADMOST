-- =============================================================================
-- ADMOST Migration 005: Normalized Runtime Indexes, Sequences & Constraints
-- Ensures multi-instance concurrency safety and full domain parity
-- =============================================================================

-- Sequences for human-readable App & AdUnit IDs across multiple API instances
CREATE SEQUENCE IF NOT EXISTS qorvyntara_app_seq START 1;
CREATE SEQUENCE IF NOT EXISTS qorvyntara_ad_unit_seq START 1;

-- Track daily spend on campaigns
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS spent_today NUMERIC(12, 4) NOT NULL DEFAULT 0.0000;

-- Allow 'VERIFIED' status on websites (WebsiteRecord uses PENDING|VERIFIED|REJECTED|SUSPENDED)
ALTER TABLE websites
  ALTER COLUMN status DROP DEFAULT;
ALTER TABLE websites
  ALTER COLUMN status TYPE VARCHAR(20) USING status::text;
ALTER TABLE websites
  ALTER COLUMN status SET DEFAULT 'PENDING';

-- Enforce single platform revenue account even though user_id IS NULL
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_financial_account
  ON financial_accounts(account_type)
  WHERE user_id IS NULL;

-- Enforce atomic nonce+event_type replay protection across all API instances
CREATE UNIQUE INDEX IF NOT EXISTS uq_ad_events_nonce_type
  ON ad_events(nonce, event_type);

-- High-frequency query indexes for ad serving, frequency capping, and analytics
CREATE INDEX IF NOT EXISTS idx_campaigns_status_format
  ON campaigns(status, format);

CREATE INDEX IF NOT EXISTS idx_ad_events_campaign_ip_time
  ON ad_events(campaign_id, ip_hash, is_test_mode, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ad_events_publisher_time
  ON ad_events(publisher_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ad_events_advertiser_time
  ON ad_events(advertiser_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fraud_alerts_time
  ON fraud_alerts(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_created_at
  ON ledger_entries(created_at ASC, id ASC);
