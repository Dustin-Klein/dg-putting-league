BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_practice, public, extensions;
SELECT no_plan();

SELECT ok(relrowsecurity AND NOT EXISTS (SELECT FROM pg_policy WHERE polrelid = c.oid),
  relname || ' uses RLS with no policies')
FROM pg_class c WHERE oid IN ('practice_sessions'::regclass, 'practice_sets'::regclass);
SELECT is_empty($$SELECT FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
  AND schemaname = 'putting_practice'$$, 'no practice Realtime exposure');
SELECT ok(NOT has_schema_privilege(client, 'putting_practice', 'USAGE,CREATE')
  AND NOT has_table_privilege(client, tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
  AND NOT has_any_column_privilege(client, tbl, 'SELECT,INSERT,UPDATE,REFERENCES'),
  client || ' has no access to ' || tbl)
FROM unnest(ARRAY['anon','authenticated']) client,
     unnest(ARRAY['practice_sessions','practice_sets']) tbl;
SELECT ok(has_schema_privilege('app_server', 'putting_practice', 'USAGE')
  AND NOT has_schema_privilege('app_server', 'putting_practice', 'CREATE'), 'server can use the schema');
SELECT table_privs_are('putting_practice', 'practice_sessions', 'app_server', ARRAY['DELETE','SELECT']);
SELECT table_privs_are('putting_practice', 'practice_sets', 'app_server', ARRAY['DELETE','INSERT','SELECT']);
SELECT is(has_column_privilege('app_server', 'practice_sessions', attname, 'INSERT'),
  attname IN ('id', 'owner_id', 'mode', 'rules_version'), 'insert grant on ' || attname)
FROM pg_attribute WHERE attrelid = 'practice_sessions'::regclass AND attnum > 0;
SELECT is(has_column_privilege('app_server', 'practice_sessions', attname, 'UPDATE'),
  attname IN ('revision', 'finished_at', 'game_points'), 'update grant on ' || attname)
FROM pg_attribute WHERE attrelid = 'practice_sessions'::regclass AND attnum > 0;

INSERT INTO auth.users (id) VALUES ('25000000-0000-0000-0000-000000000001');
INSERT INTO practice_sessions (id, owner_id, mode, rules_version)
VALUES ('25000000-0000-0000-0000-000000000002', '25000000-0000-0000-0000-000000000001', 'free', 1);
SELECT is(revision, 0, 'new drafts start at revision zero') FROM practice_sessions
WHERE id = '25000000-0000-0000-0000-000000000002';
SELECT throws_ok($$INSERT INTO practice_sessions (id, owner_id, mode, rules_version)
  VALUES (gen_random_uuid(), '25000000-0000-0000-0000-000000000001', 'ladder', 1)$$,
  '23505', NULL, 'one draft across all modes per account');
SELECT throws_ok(format($$UPDATE practice_sessions SET %s
  WHERE id = '25000000-0000-0000-0000-000000000002'$$, change),
  '23514', NULL, 'rejects ' || change)
FROM unnest(ARRAY['revision = -1', 'mode = ''unknown''', 'rules_version = 0',
  'finished_at = started_at - interval ''1 minute''', 'game_points = 0, mode = ''ladder''',
  'finished_at = started_at, game_points = 1', 'finished_at = started_at, mode = ''ladder''',
  'finished_at = started_at, mode = ''pressure_18'', game_points = -1']) change;
INSERT INTO practice_sets VALUES ('25000000-0000-0000-0000-000000000002', 1, 15, 5, 3);
SELECT throws_ok(format($$UPDATE practice_sets SET %s
  WHERE session_id = '25000000-0000-0000-0000-000000000002'$$, change),
  '23514', NULL, 'rejects ' || change)
FROM unnest(ARRAY['position = 0', 'distance_ft = 0', 'distance_ft = 101',
  'attempts = 0, makes = 0', 'attempts = 21', 'makes = -1', 'makes = 6']) change;
UPDATE practice_sessions SET finished_at = started_at WHERE id = '25000000-0000-0000-0000-000000000002';
INSERT INTO practice_sessions (id, owner_id, mode, rules_version)
VALUES (gen_random_uuid(), '25000000-0000-0000-0000-000000000001', 'pressure_18', 1);
UPDATE auth.users SET deleted_at = now() WHERE id = '25000000-0000-0000-0000-000000000001';
SELECT is(count(*), 2::bigint, 'soft deletion retains history and draft')
FROM practice_sessions WHERE owner_id = '25000000-0000-0000-0000-000000000001';
DELETE FROM auth.users WHERE id = '25000000-0000-0000-0000-000000000001';
SELECT is_empty($$SELECT FROM practice_sessions WHERE owner_id = '25000000-0000-0000-0000-000000000001'$$,
  'hard deletion removes sessions');
SELECT is_empty($$SELECT FROM practice_sets WHERE session_id = '25000000-0000-0000-0000-000000000002'$$,
  'hard deletion removes sets');
SELECT * FROM finish();
ROLLBACK;
