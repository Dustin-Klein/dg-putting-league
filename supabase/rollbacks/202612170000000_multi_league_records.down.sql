-- Revert application first. Preserve verification audit records.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('site-admin', 0));
LOCK TABLE putting_league.site_admin_audit IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE
  archive text := 'site_admin_archive_' || txid_current();
BEGIN
  EXECUTE format('CREATE SCHEMA %I', archive);
  EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC, anon, authenticated, app_server', archive);
  EXECUTE format($query$
    CREATE TABLE %I.site_admin_audit AS
    WITH archived AS (
      DELETE FROM putting_league.site_admin_audit
      WHERE action IN ('verify_league_history', 'unverify_league_history')
      RETURNING *
    )
    SELECT * FROM archived
  $query$, archive);
  EXECUTE format('REVOKE ALL ON %I.site_admin_audit FROM PUBLIC, anon, authenticated, app_server', archive);
END $$;
ALTER TABLE putting_league.site_admin_audit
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
-- Collapse league settings to one legacy pool, preferring recent participation.
LOCK TABLE putting_league.league_player_settings IN ACCESS EXCLUSIVE MODE;
WITH last_entry AS (
  SELECT ep.player_id, e.league_id, max(ep.created_at) AS entered_at
  FROM putting_league.event_players ep
  JOIN putting_league.events e ON e.id = ep.event_id
  GROUP BY ep.player_id, e.league_id
)
INSERT INTO putting_league.player_profiles AS profile (player_id, default_pool)
SELECT DISTINCT ON (s.player_id) s.player_id, s.default_pool
FROM putting_league.league_player_settings s
LEFT JOIN last_entry USING (player_id, league_id)
ORDER BY s.player_id, last_entry.entered_at DESC NULLS LAST, s.updated_at DESC, s.league_id
ON CONFLICT (player_id) DO UPDATE SET default_pool = EXCLUDED.default_pool
WHERE profile.default_pool IS NULL;

DROP TABLE putting_league.league_player_settings;
ALTER TABLE putting_league.leagues DROP COLUMN history_verified;
COMMIT;
