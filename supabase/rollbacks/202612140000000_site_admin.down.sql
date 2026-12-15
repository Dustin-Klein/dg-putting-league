-- Revert application first. Archive each history separately, without retaining
-- any FK that could block Auth operations or restoring access on redeployment.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('site-admin', 0));
REVOKE ALL ON putting_league.site_admin_audit FROM app_server;
REVOKE INSERT (actor_id, target_id, action, reason, changed_fields)
  ON putting_league.site_admin_audit FROM app_server;
DO $$
DECLARE
  archive text := 'site_admin_archive_' || txid_current();
BEGIN
  EXECUTE format('CREATE SCHEMA %I', archive);
  EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC, anon, authenticated, app_server', archive);
  EXECUTE format('ALTER TABLE putting_league.site_admin_audit SET SCHEMA %I', archive);
  EXECUTE format('CREATE TABLE %I.site_admins AS SELECT * FROM putting_league.site_admins', archive);
  EXECUTE format('REVOKE ALL ON %I.site_admins FROM PUBLIC, anon, authenticated, app_server', archive);
END $$;
DROP TABLE putting_league.site_admins;
COMMIT;
