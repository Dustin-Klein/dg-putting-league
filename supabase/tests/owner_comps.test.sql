BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_league, public, extensions;
SELECT no_plan();

SELECT ok(relrowsecurity, 'RLS enabled') FROM pg_class WHERE oid = 'putting_league.owner_comps'::regclass;
SELECT policies_are('putting_league', 'owner_comps', ARRAY[]::name[]);
SELECT table_privs_are('putting_league', 'owner_comps', 'anon', ARRAY[]::text[]);
SELECT table_privs_are('putting_league', 'owner_comps', 'authenticated', ARRAY[]::text[]);
SELECT table_privs_are('putting_league', 'owner_comps', 'app_server', ARRAY['SELECT','INSERT','UPDATE','DELETE']);
SELECT hasnt_fk('putting_league', 'owner_comps', 'coverage outlives a deleted account');
SELECT is_empty(
  $$SELECT 1 FROM pg_publication_tables WHERE schemaname = 'putting_league' AND tablename = 'owner_comps'$$,
  'not published to Realtime');

SELECT lives_ok(format(
  'INSERT INTO site_admin_audit (action, actor_id, target_id, reason, changed_fields)
   SELECT %L, id, id, ''coverage'', ''{coverage}'' FROM (SELECT gen_random_uuid() AS id) actor', action), action)
FROM unnest(ARRAY['set_owner_coverage', 'remove_owner_coverage']) action;

SELECT throws_ok($$
  INSERT INTO site_admin_audit (action, actor_id, target_id, target_label, reason, changed_fields)
  VALUES ('set_owner_coverage', gen_random_uuid(), gen_random_uuid(), 'League', 'coverage', '{coverage}')
$$, '23514', NULL, 'no label on owner coverage');

SELECT throws_ok(format(
  'INSERT INTO site_admin_audit (action, actor_id, target_id, subject_id, reason, changed_fields)
   VALUES (%L, %L, gen_random_uuid(), %L, %L, %L)',
  action, actor, subject, reason, fields), '23514', NULL, description)
FROM (VALUES
  ('set_owner_coverage', gen_random_uuid(), NULL, 'coverage', '{}', 'missing coverage field'),
  ('remove_owner_coverage', gen_random_uuid(), NULL, 'coverage', '{name}', 'wrong field'),
  ('set_owner_coverage', NULL, NULL, 'coverage', '{coverage}', 'missing actor'),
  ('set_owner_coverage', gen_random_uuid(), gen_random_uuid(), 'coverage', '{coverage}', 'unrelated subject'),
  ('set_owner_coverage', gen_random_uuid(), NULL, 'typo', '{coverage}', 'player reason'),
  ('update_league', gen_random_uuid(), NULL, 'coverage', '{coverage}', 'coverage on another action')
) AS invalid(action, actor, subject, reason, fields, description);

SELECT * FROM finish();
ROLLBACK;
