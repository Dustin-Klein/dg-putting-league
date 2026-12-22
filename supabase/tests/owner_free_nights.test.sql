BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_league, public, extensions;
SELECT no_plan();

SELECT ok(relrowsecurity, 'RLS enabled') FROM pg_class WHERE oid = 'putting_league.owner_free_nights'::regclass;
SELECT policies_are('putting_league', 'owner_free_nights', ARRAY[]::name[]);
SELECT table_privs_are('putting_league', 'owner_free_nights', 'anon', ARRAY[]::text[]);
SELECT table_privs_are('putting_league', 'owner_free_nights', 'authenticated', ARRAY[]::text[]);
SELECT table_privs_are('putting_league', 'owner_free_nights', 'app_server', ARRAY['SELECT','INSERT','UPDATE']);
SELECT hasnt_fk('putting_league', 'owner_free_nights', 'usage outlives a deleted owner');
SELECT is_empty(
  $$SELECT 1 FROM pg_publication_tables WHERE schemaname = 'putting_league' AND tablename = 'owner_free_nights'$$,
  'not published to Realtime');

SELECT * FROM finish();
ROLLBACK;
