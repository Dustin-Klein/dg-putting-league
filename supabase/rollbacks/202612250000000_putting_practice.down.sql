-- Revert the app first. Run only for emergency removal of the schema.
BEGIN;
LOCK TABLE putting_practice.practice_sessions, putting_practice.practice_sets IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE
  archive text := 'practice_archive_' || txid_current();
  source_table text;
  counts_match boolean;
BEGIN
  EXECUTE format('CREATE SCHEMA %I', archive);
  EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC, anon, authenticated, app_server', archive);
  FOREACH source_table IN ARRAY ARRAY['practice_sessions', 'practice_sets'] LOOP
    EXECUTE format('CREATE TABLE %1$I.%2$I AS TABLE putting_practice.%2$I', archive, source_table);
    EXECUTE format('REVOKE ALL ON %I.%I FROM PUBLIC, anon, authenticated, app_server', archive, source_table);
    EXECUTE format('SELECT (SELECT count(*) FROM %1$I.%2$I) = (SELECT count(*) FROM putting_practice.%2$I)',
                   archive, source_table) INTO counts_match;
    IF NOT counts_match THEN
      RAISE EXCEPTION 'Failed to archive %', source_table;
    END IF;
  END LOOP;
END $$;
DROP TABLE putting_practice.practice_sets, putting_practice.practice_sessions;
DROP SCHEMA putting_practice;
COMMIT;
