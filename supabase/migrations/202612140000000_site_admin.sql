-- Site operations are independent of league membership. No seed or automatic grant.
CREATE TABLE putting_league.site_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  granted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- History must survive revocation and account/player deletion. Keep only identifiers
-- and controlled codes, never names or free-form text. Writes use the site lock.
CREATE TABLE putting_league.site_admin_audit (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid,
  target_id uuid NOT NULL,
  action text NOT NULL,
  reason text NOT NULL,
  changed_fields text[] NOT NULL DEFAULT '{}',
  CONSTRAINT site_admin_audit_valid CHECK (
    (action = 'bootstrap' AND actor_id IS NULL AND reason IN ('onboarding', 'security')
      AND changed_fields = '{}')
    OR (action IN ('grant', 'revoke') AND actor_id IS NOT NULL AND actor_id <> target_id
      AND reason IN ('onboarding', 'offboarding', 'security', 'coverage') AND changed_fields = '{}')
    OR (action = 'correct_player' AND actor_id IS NOT NULL
      AND reason IN ('typo', 'player_request', 'duplicate_name')
      AND changed_fields IN ('{full_name}', '{nickname}', '{full_name,nickname}'))
  )
);

ALTER TABLE putting_league.site_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE putting_league.site_admin_audit ENABLE ROW LEVEL SECURITY;

-- Undo inherited default privileges, including UPDATE and DELETE on history.
REVOKE ALL ON putting_league.site_admins, putting_league.site_admin_audit
  FROM PUBLIC, anon, authenticated, app_server;
REVOKE ALL ON SEQUENCE putting_league.site_admin_audit_id_seq
  FROM PUBLIC, anon, authenticated, app_server;
GRANT SELECT, DELETE, INSERT (user_id) ON putting_league.site_admins TO app_server;
GRANT SELECT, INSERT (actor_id, target_id, action, reason, changed_fields)
  ON putting_league.site_admin_audit TO app_server;
