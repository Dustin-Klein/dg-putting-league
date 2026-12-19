BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_league, public, extensions;
SELECT no_plan();

SELECT ok(relrowsecurity, 'RLS enabled') FROM pg_class WHERE oid = 'putting_league.deletion_copies'::regclass;
SELECT table_privs_are('putting_league', 'deletion_copies', 'anon', ARRAY[]::text[]);
SELECT table_privs_are('putting_league', 'deletion_copies', 'authenticated', ARRAY[]::text[]);
SELECT table_privs_are('putting_league', 'deletion_copies', 'app_server', ARRAY['SELECT']);
SELECT column_privs_are('putting_league', 'deletion_copies', col, 'app_server', ARRAY['INSERT','SELECT'])
  FROM unnest(ARRAY['deleted_by','kind','target_id','label','rows']) col;
SELECT column_privs_are('putting_league', 'deletion_copies', col, 'app_server', ARRAY['SELECT'])
  FROM unnest(ARRAY['id','deleted_at']) col;
SELECT ok(NOT has_sequence_privilege(r, 'putting_league.deletion_copies_id_seq', 'USAGE,SELECT,UPDATE'), r)
  FROM unnest(ARRAY['anon','authenticated','app_server']) r;

SELECT * FROM finish();
ROLLBACK;
