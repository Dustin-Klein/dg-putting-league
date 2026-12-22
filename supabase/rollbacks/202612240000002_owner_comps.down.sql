-- Revert application first. Preserve coverage and its audit history.
-- Reapplying the migration backfills again: afterwards, replace those rows with the archived owner_comps rows and restore the archived audit rows.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('site-admin', 0));
LOCK TABLE putting_league.owner_comps IN ACCESS EXCLUSIVE MODE;
LOCK TABLE putting_league.site_admin_audit IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE
  archive text := 'site_admin_archive_' || txid_current();
BEGIN
  EXECUTE format('CREATE SCHEMA %I', archive);
  EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC, anon, authenticated, app_server', archive);
  EXECUTE format('CREATE TABLE %I.owner_comps AS TABLE putting_league.owner_comps', archive);
  EXECUTE format($query$
    CREATE TABLE %I.site_admin_audit AS
    WITH archived AS (
      DELETE FROM putting_league.site_admin_audit
      WHERE action IN ('set_owner_coverage', 'remove_owner_coverage')
      RETURNING *
    )
    SELECT * FROM archived
  $query$, archive);
  EXECUTE format('REVOKE ALL ON %1$I.owner_comps, %1$I.site_admin_audit FROM PUBLIC, anon, authenticated, app_server', archive);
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
          OR (action IN ('verify_league_history', 'unverify_league_history')
            AND changed_fields = '{history_verified}')
          OR (action = 'update_event' AND changed_fields IN
            ('{event_date}', '{location}', '{event_date,location}', '{location,event_date}'))
          OR (action IN ('delete_league', 'delete_event') AND changed_fields = '{}')
          OR (action = 'restore_event' AND changed_fields IN ('{}', '{access_code}'))
          OR (action = 'restore_league' AND changed_fields IN ('{}', '{access_code}', '{name}', '{name,access_code}'))
        ))
        OR (subject_id IS NOT NULL AND subject_id <> actor_id AND (
          (action = 'transfer_league_owner' AND changed_fields = '{owner}')
          OR (action IN ('add_league_admin', 'remove_league_admin') AND changed_fields = '{admins}')
        ))
      )
    )
    OR (actor_id IS NOT NULL AND subject_id IS NOT NULL AND target_label IS NOT NULL
      AND changed_fields = '{}' AND (
        (action = 'remove_player_link'
          AND reason IN ('wrong_player', 'player_request', 'account_unavailable', 'security', 'moved'))
        OR (action = 'assign_player_link'
          AND reason IN ('confirmed_in_person', 'confirmed_by_contact', 'evidence'))
        OR (action = 'dismiss_player_report' AND reason IN ('not_confirmed', 'holder_confirmed', 'misuse'))
      )
    )
  );
DROP TABLE putting_league.owner_comps;
COMMIT;
