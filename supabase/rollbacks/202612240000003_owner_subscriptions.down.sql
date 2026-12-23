-- Revert application first. Preserve billing history and Stripe IDs.
BEGIN;
LOCK TABLE putting_league.owner_subscriptions IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE
  archive text := 'owner_subscriptions_archive_' || txid_current();
BEGIN
  IF EXISTS (SELECT FROM putting_league.owner_subscriptions WHERE closed_at IS NULL) THEN
    RAISE EXCEPTION 'Cannot archive open owner subscriptions';
  END IF;
  REVOKE ALL ON putting_league.owner_subscriptions FROM PUBLIC, anon, authenticated, app_server;
  EXECUTE format('CREATE SCHEMA %I', archive);
  EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC, anon, authenticated, app_server', archive);
  EXECUTE format('ALTER TABLE putting_league.owner_subscriptions SET SCHEMA %I', archive);
END $$;
COMMIT;
