-- =============================================================================
-- ADMOST Phase 2 Migration 003: Extended Audit Logs
-- =============================================================================

-- Extend audit_logs if not already structured
ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS ip_address INET,
  ADD COLUMN IF NOT EXISTS user_agent TEXT,
  ADD COLUMN IF NOT EXISTS actor_email VARCHAR(255),
  ADD COLUMN IF NOT EXISTS changes JSONB DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor      ON audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource   ON audit_logs(resource_type, resource_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);

-- Role-based permissions view (read-only convenience)
CREATE OR REPLACE VIEW v_user_permissions AS
SELECT
  u.id AS user_id,
  u.email,
  u.role,
  u.verification_status,
  u.is_active,
  CASE u.role
    WHEN 'ADMIN' THEN
      ARRAY['users:read','users:write','apps:read','apps:write','apps:approve',
            'campaigns:read','campaigns:write','audit:read','payouts:manage']
    WHEN 'ADVERTISER' THEN
      ARRAY['profile:read','profile:write','campaigns:read','campaigns:write',
            'creatives:upload','analytics:read']
    WHEN 'PUBLISHER' THEN
      ARRAY['profile:read','profile:write','apps:register','ad-units:manage',
            'websites:register','analytics:read','payouts:request']
    WHEN 'DEVELOPER' THEN
      ARRAY['apps:read','sdk:access','analytics:read']
    ELSE ARRAY[]::TEXT[]
  END AS permissions
FROM users u;
