-- Keep account status private. Only eligible accounts can receive league roles.
CREATE VIEW app_private.active_user_emails AS
  SELECT id, email FROM auth.users
  WHERE deleted_at IS NULL AND NOT is_anonymous
    AND (banned_until IS NULL OR banned_until <= now());
REVOKE ALL ON app_private.active_user_emails FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_private.active_user_emails TO app_server;

-- Snapshot the target label, never account email. No FK on subject_id because
-- history must outlive the affected Auth account.
ALTER TABLE putting_league.site_admin_audit
  ADD COLUMN subject_id uuid,
  ADD COLUMN target_label text,
  DROP CONSTRAINT site_admin_audit_valid,
  ADD CONSTRAINT site_admin_audit_valid CHECK (
    (subject_id IS NULL AND target_label IS NULL AND (
      (action = 'bootstrap' AND actor_id IS NULL AND reason IN ('onboarding', 'security')
        AND changed_fields = '{}')
      OR (action IN ('grant', 'revoke') AND actor_id IS NOT NULL AND actor_id <> target_id
        AND reason IN ('onboarding', 'offboarding', 'security', 'coverage') AND changed_fields = '{}')
      OR (action = 'correct_player' AND actor_id IS NOT NULL
        AND reason IN ('typo', 'player_request', 'duplicate_name')
        AND changed_fields IN ('{full_name}', '{nickname}', '{full_name,nickname}'))
    ))
    OR (actor_id IS NOT NULL
      AND reason IN ('organizer_request', 'correction', 'cleanup', 'security', 'coverage')
      AND (
        (subject_id IS NULL AND (
          (action = 'update_league' AND changed_fields IN ('{name}', '{city}', '{name,city}', '{city,name}'))
          OR (action = 'update_event' AND changed_fields IN
            ('{event_date}', '{location}', '{event_date,location}', '{location,event_date}'))
          OR (action IN ('delete_league', 'delete_event') AND changed_fields = '{}')
        ))
        OR (subject_id IS NOT NULL AND subject_id <> actor_id AND (
          (action = 'transfer_league_owner' AND changed_fields = '{owner}')
          OR (action IN ('add_league_admin', 'remove_league_admin') AND changed_fields = '{admins}')
        ))
      )
    )
  );
GRANT INSERT (subject_id, target_label) ON putting_league.site_admin_audit TO app_server;
