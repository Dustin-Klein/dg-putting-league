-- Revert application first. Preserve deletion copies in a private archive schema.
BEGIN;
REVOKE ALL ON putting_league.deletion_copies FROM app_server;
REVOKE INSERT (deleted_by, kind, target_id, label, rows) ON putting_league.deletion_copies FROM app_server;
DO $$
DECLARE
  archive text := 'deletion_copies_archive_' || txid_current();
BEGIN
  EXECUTE format('CREATE SCHEMA %I', archive);
  EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC, anon, authenticated, app_server', archive);
  EXECUTE format('ALTER TABLE putting_league.deletion_copies SET SCHEMA %I', archive);
END $$;
COMMIT;
