-- Revert application first. Preserve free-night usage and releases.
BEGIN;
REVOKE ALL ON putting_league.owner_free_nights FROM PUBLIC, anon, authenticated, app_server;
DO $$
DECLARE
  archive text := 'owner_free_nights_archive_' || txid_current();
BEGIN
  EXECUTE format('CREATE SCHEMA %I', archive);
  EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC, anon, authenticated, app_server', archive);
  EXECUTE format('ALTER TABLE putting_league.owner_free_nights SET SCHEMA %I', archive);
END $$;
COMMIT;
