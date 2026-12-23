BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_league, public, extensions;
SELECT no_plan();

SELECT ok(relrowsecurity, 'RLS enabled') FROM pg_class WHERE oid = 'putting_league.owner_nights'::regclass;
SELECT policies_are('putting_league', 'owner_nights', ARRAY[]::name[]);
SELECT table_privs_are('putting_league', 'owner_nights', 'anon', ARRAY[]::text[]);
SELECT table_privs_are('putting_league', 'owner_nights', 'authenticated', ARRAY[]::text[]);
SELECT table_privs_are('putting_league', 'owner_nights', 'app_server', ARRAY['SELECT','INSERT','UPDATE']);
SELECT hasnt_fk('putting_league', 'owner_nights', 'usage outlives a deleted owner');
SELECT is_empty(
  $$SELECT 1 FROM pg_publication_tables WHERE schemaname = 'putting_league' AND tablename = 'owner_nights'$$,
  'not published to Realtime');

INSERT INTO putting_league.owner_nights (event_id, owner_id, covered_by)
SELECT gen_random_uuid(), gen_random_uuid(), kind FROM unnest(ARRAY['free', 'complimentary', 'paid']) AS kind;
SELECT throws_ok(
  $$INSERT INTO putting_league.owner_nights (event_id, owner_id, covered_by)
    VALUES (gen_random_uuid(), gen_random_uuid(), 'unknown')$$,
  '23514', NULL, 'rejects unknown coverage');

SELECT * FROM finish();
ROLLBACK;
