BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_league, public, extensions;
SELECT no_plan();

SELECT ok(relrowsecurity AND NOT EXISTS (
  SELECT FROM pg_policy WHERE polrelid = c.oid
), 'RLS enabled without policies')
FROM pg_class c WHERE oid = 'player_claims'::regclass;
SELECT is_empty($$SELECT FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
  AND schemaname = 'putting_league' AND tablename = 'player_claims'$$, 'no Realtime publication');

SELECT ok(NOT has_table_privilege(client, 'player_claims',
    'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
  AND NOT has_any_column_privilege(client, 'player_claims', 'SELECT,INSERT,UPDATE,REFERENCES'),
  client || ' has no table or column privileges')
FROM unnest(ARRAY['anon','authenticated']) client;

SELECT is(has_column_privilege('app_server', 'player_claims', attname, 'INSERT'),
  attname IN ('user_id', 'player_id'), 'insert grant on ' || attname)
FROM pg_attribute WHERE attrelid = 'player_claims'::regclass AND attnum > 0;
SELECT is(has_column_privilege('app_server', 'player_claims', attname, 'UPDATE'),
  attname IN ('status', 'decided_at'), 'update grant on ' || attname)
FROM pg_attribute WHERE attrelid = 'player_claims'::regclass AND attnum > 0;

INSERT INTO auth.users (id) VALUES ('21000000-0000-0000-0000-000000000001'),
  ('21000000-0000-0000-0000-000000000002');
INSERT INTO public.players (id, full_name)
VALUES ('21000000-0000-0000-0000-000000000003', 'Claim Test');

INSERT INTO player_claims (user_id, player_id)
VALUES ('21000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000003'),
       ('21000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000003');
SELECT is(count(*), 2::bigint, 'two pending requests for one player')
FROM player_claims WHERE player_id = '21000000-0000-0000-0000-000000000003' AND status = 'pending';
SELECT throws_ok($$INSERT INTO player_claims (user_id, player_id)
  VALUES ('21000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000003')$$,
  '23505', NULL, 'one request per account');

SELECT throws_ok(format('UPDATE player_claims SET status = %L, decided_at = %s
  WHERE user_id = %L', status, decision, '21000000-0000-0000-0000-000000000001'),
  '23514', NULL, 'invalid decision: ' || status || ' ' || decision)
FROM (VALUES ('pending','now()'), ('approved','NULL'), ('rejected','NULL'), ('other','now()'))
  invalid(status, decision);

UPDATE player_claims SET status = 'approved', decided_at = now()
WHERE user_id = '21000000-0000-0000-0000-000000000001';
SELECT throws_ok($$UPDATE player_claims SET status = 'approved', decided_at = now()
  WHERE user_id = '21000000-0000-0000-0000-000000000002'$$,
  '23505', NULL, 'one approved link per player');
SELECT throws_ok($$DELETE FROM public.players WHERE id = '21000000-0000-0000-0000-000000000003'$$,
  '23503', NULL, 'cannot delete a claimed player');

UPDATE auth.users SET deleted_at = now() WHERE id = '21000000-0000-0000-0000-000000000001';
SELECT isnt_empty($$SELECT FROM player_claims WHERE user_id = '21000000-0000-0000-0000-000000000001'$$,
  'soft deletion keeps the link');
DELETE FROM auth.users WHERE id = '21000000-0000-0000-0000-000000000001';
SELECT is_empty($$SELECT FROM player_claims WHERE user_id = '21000000-0000-0000-0000-000000000001'$$,
  'hard deletion removes the link');

WITH rules(action, reasons) AS (VALUES
  ('approve_player_claim', ARRAY['confirmed_in_person','confirmed_by_contact']),
  ('reject_player_claim', ARRAY['not_confirmed','wrong_player','already_linked']),
  ('remove_player_link', ARRAY['wrong_player','player_request','account_unavailable','security'])
), cases AS (
  SELECT action, reason, reason = ANY(reasons) AS valid, format(
    'INSERT INTO site_admin_audit (action, reason, actor_id, subject_id, target_id, target_label)
     SELECT %L, %L, id, id, gen_random_uuid(), ''#184'' FROM (SELECT gen_random_uuid() id) actor',
    action, reason) AS stmt
  FROM rules CROSS JOIN (SELECT unnest(reasons) AS reason FROM rules UNION SELECT 'unknown') codes
)
SELECT CASE WHEN valid THEN lives_ok(stmt, action || ' allows ' || reason)
  ELSE throws_ok(stmt, '23514', NULL, action || ' rejects ' || reason) END FROM cases;

SELECT throws_ok(format(
  'INSERT INTO site_admin_audit (action, reason, actor_id, subject_id, target_id, target_label, changed_fields)
   VALUES (''approve_player_claim'', ''confirmed_in_person'', %L, %L, gen_random_uuid(), %L, %L)',
  actor, subject, label, fields), '23514', NULL, description)
FROM (VALUES
  (NULL, gen_random_uuid(), '#184', '{}', 'actor required'),
  (gen_random_uuid(), NULL, '#184', '{}', 'subject required'),
  (gen_random_uuid(), gen_random_uuid(), NULL, '{}', 'label required'),
  (gen_random_uuid(), gen_random_uuid(), '#184', '{name}', 'no changed fields')
) invalid(actor, subject, label, fields, description);

SELECT * FROM finish();
ROLLBACK;
