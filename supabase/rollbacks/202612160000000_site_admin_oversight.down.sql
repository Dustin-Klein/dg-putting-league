-- Revert application first. Preserve oversight records outside the pre-oversight history.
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
      WHERE action NOT IN ('bootstrap', 'grant', 'revoke', 'correct_player')
      RETURNING *
    )
    SELECT * FROM archived
  $query$, archive);
  EXECUTE format('REVOKE ALL ON %I.site_admin_audit FROM PUBLIC, anon, authenticated, app_server', archive);
END $$;
ALTER TABLE putting_league.site_admin_audit
  DROP CONSTRAINT site_admin_audit_valid,
  DROP COLUMN subject_id,
  DROP COLUMN target_label,
  ADD CONSTRAINT site_admin_audit_valid CHECK (
    (action = 'bootstrap' AND actor_id IS NULL AND reason IN ('onboarding', 'security')
      AND changed_fields = '{}')
    OR (action IN ('grant', 'revoke') AND actor_id IS NOT NULL AND actor_id <> target_id
      AND reason IN ('onboarding', 'offboarding', 'security', 'coverage') AND changed_fields = '{}')
    OR (action = 'correct_player' AND actor_id IS NOT NULL
      AND reason IN ('typo', 'player_request', 'duplicate_name')
      AND changed_fields IN ('{full_name}', '{nickname}', '{full_name,nickname}'))
  );
DROP VIEW app_private.active_user_emails;
COMMIT;
