BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_league, public, extensions;
SELECT no_plan();

SELECT ok(relrowsecurity AND NOT EXISTS (
  SELECT FROM pg_policy WHERE polrelid = c.oid
), relname || ' has RLS enabled without policies')
FROM pg_class c WHERE oid IN ('player_claims'::regclass, 'player_claim_reports'::regclass);
SELECT is_empty($$SELECT FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
  AND schemaname = 'putting_league' AND tablename IN ('player_claims', 'player_claim_reports')$$,
  'no Realtime publication');

SELECT ok(NOT has_table_privilege(client, tbl,
    'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
  AND NOT has_any_column_privilege(client, tbl, 'SELECT,INSERT,UPDATE,REFERENCES'),
  client || ' has no table or column privileges on ' || tbl)
FROM unnest(ARRAY['anon','authenticated']) client,
  unnest(ARRAY['player_claims','player_claim_reports']) tbl;

SELECT is(has_column_privilege('app_server', 'player_claims', attname, 'INSERT'),
  attname IN ('user_id', 'player_id'), 'insert grant on ' || attname)
FROM pg_attribute WHERE attrelid = 'player_claims'::regclass AND attnum > 0;
SELECT ok(has_table_privilege('app_server', 'player_claims', 'SELECT')
  AND has_table_privilege('app_server', 'player_claims', 'DELETE')
  AND NOT has_table_privilege('app_server', 'player_claims', 'INSERT,UPDATE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
  AND NOT has_any_column_privilege('app_server', 'player_claims', 'UPDATE,REFERENCES'),
  'app_server can only read, delete and insert the granted columns');

SELECT is(has_column_privilege('app_server', 'player_claim_reports', attname, 'INSERT'),
  attname IN ('reporter_id', 'player_id', 'note'), 'report insert grant on ' || attname)
FROM pg_attribute WHERE attrelid = 'player_claim_reports'::regclass AND attnum > 0;
SELECT is(has_column_privilege('app_server', 'player_claim_reports', attname, 'UPDATE'),
  attname <> 'reporter_id', 'report update grant on ' || attname)
FROM pg_attribute WHERE attrelid = 'player_claim_reports'::regclass AND attnum > 0;
SELECT ok(has_table_privilege('app_server', 'player_claim_reports', 'SELECT')
  AND has_table_privilege('app_server', 'player_claim_reports', 'DELETE')
  AND NOT has_table_privilege('app_server', 'player_claim_reports',
    'INSERT,UPDATE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
  AND NOT has_any_column_privilege('app_server', 'player_claim_reports', 'REFERENCES'),
  'app_server can only read, delete and write the granted report columns');

INSERT INTO auth.users (id) VALUES ('21000000-0000-0000-0000-000000000001'),
  ('21000000-0000-0000-0000-000000000002');
INSERT INTO public.players (id, full_name)
VALUES ('21000000-0000-0000-0000-000000000003', 'Claim Test'),
       ('21000000-0000-0000-0000-000000000004', 'Other Claim Test');

INSERT INTO player_claims (user_id, player_id)
VALUES ('21000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000003');
SELECT isnt(claimed_at, NULL, 'claim time is set by default')
FROM player_claims WHERE user_id = '21000000-0000-0000-0000-000000000001';
SELECT throws_ok($$INSERT INTO player_claims (user_id, player_id)
  VALUES ('21000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000004')$$,
  '23505', NULL, 'one player per account');
SELECT throws_ok($$INSERT INTO player_claims (user_id, player_id)
  VALUES ('21000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000003')$$,
  '23505', NULL, 'one account per player');
SELECT throws_ok($$DELETE FROM public.players WHERE id = '21000000-0000-0000-0000-000000000003'$$,
  '23503', NULL, 'cannot delete a claimed player');

UPDATE auth.users SET deleted_at = now() WHERE id = '21000000-0000-0000-0000-000000000001';
SELECT isnt_empty($$SELECT FROM player_claims WHERE user_id = '21000000-0000-0000-0000-000000000001'$$,
  'soft deletion keeps the link');
DELETE FROM auth.users WHERE id = '21000000-0000-0000-0000-000000000001';
SELECT is_empty($$SELECT FROM player_claims WHERE user_id = '21000000-0000-0000-0000-000000000001'$$,
  'hard deletion removes the link');

SELECT throws_ok(format('INSERT INTO player_claim_reports (reporter_id, player_id, note)
  VALUES (%L, %L, repeat(''x'', %s))', '21000000-0000-0000-0000-000000000002',
  '21000000-0000-0000-0000-000000000003', len), '23514', NULL, len || ' character note is refused')
FROM unnest(ARRAY[0, 501]) len;
SELECT lives_ok($$INSERT INTO player_claim_reports (reporter_id, player_id, note)
  VALUES ('21000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000003', 'x')$$,
  '1 character note is allowed');
SELECT throws_ok($$INSERT INTO player_claim_reports (reporter_id, player_id, note)
  VALUES ('21000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000004', 'Me')$$,
  '23505', NULL, 'one report per account');

UPDATE player_claim_reports SET dismissed_at = now();
CREATE TEMP TABLE first_report AS SELECT id, reported_at FROM player_claim_reports;
INSERT INTO putting_league.player_claim_reports AS r (reporter_id, player_id, note)
VALUES ('21000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000004', repeat('é', 500))
ON CONFLICT (reporter_id) DO UPDATE SET id = excluded.id, player_id = excluded.player_id,
  note = excluded.note, reported_at = excluded.reported_at, dismissed_at = NULL;
SELECT ok(r.id <> f.id AND r.reported_at > f.reported_at AND r.dismissed_at IS NULL
  AND char_length(r.note) = 500 AND r.player_id = '21000000-0000-0000-0000-000000000004',
  'a new report replaces a dismissed one in place, with a 500 character note')
FROM player_claim_reports r, first_report f;

DELETE FROM public.players WHERE id = '21000000-0000-0000-0000-000000000004';
SELECT is_empty('SELECT FROM player_claim_reports', 'deleting a player removes its reports');
INSERT INTO player_claim_reports (reporter_id, player_id, note)
VALUES ('21000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000003', 'Me');
DELETE FROM auth.users WHERE id = '21000000-0000-0000-0000-000000000002';
SELECT is_empty('SELECT FROM player_claim_reports', 'hard deletion removes the report');

WITH rules(action, reasons) AS (VALUES
  ('remove_player_link', ARRAY['wrong_player','player_request','account_unavailable','security','moved']),
  ('assign_player_link', ARRAY['confirmed_in_person','confirmed_by_contact','evidence']),
  ('dismiss_player_report', ARRAY['not_confirmed','holder_confirmed','misuse']),
  ('approve_player_claim', '{}'),
  ('reject_player_claim', '{}')
), cases AS (
  SELECT action, reason, reason = ANY(reasons) AS valid, format(
    'INSERT INTO site_admin_audit (action, reason, actor_id, subject_id, target_id, target_label)
     SELECT %L, %L, id, id, gen_random_uuid(), ''#184'' FROM (SELECT gen_random_uuid() id) actor',
    action, reason) AS stmt
  FROM rules CROSS JOIN unnest(ARRAY['wrong_player','player_request','account_unavailable','security','moved',
    'confirmed_in_person','confirmed_by_contact','evidence','not_confirmed','holder_confirmed','misuse','unknown']) reason
)
SELECT CASE WHEN valid THEN lives_ok(stmt, action || ' allows ' || reason)
  ELSE throws_ok(stmt, '23514', NULL, action || ' rejects ' || reason) END FROM cases;

SELECT lives_ok(format(
  'INSERT INTO site_admin_audit (action, reason, actor_id, subject_id, target_id, changed_fields)
   VALUES (%L, %L, %L, %L, gen_random_uuid(), %L)', action, reason, actor, subject, fields),
  action || ' is still allowed')
FROM (VALUES
  ('bootstrap', 'onboarding', NULL, NULL, '{}'),
  ('grant', 'onboarding', gen_random_uuid(), NULL, '{}'),
  ('revoke', 'offboarding', gen_random_uuid(), NULL, '{}'),
  ('correct_player', 'typo', gen_random_uuid(), NULL, '{full_name}'),
  ('update_league', 'correction', gen_random_uuid(), NULL, '{name}'),
  ('verify_league_history', 'correction', gen_random_uuid(), NULL, '{history_verified}'),
  ('unverify_league_history', 'correction', gen_random_uuid(), NULL, '{history_verified}'),
  ('update_event', 'correction', gen_random_uuid(), NULL, '{location}'),
  ('delete_league', 'cleanup', gen_random_uuid(), NULL, '{}'),
  ('delete_event', 'cleanup', gen_random_uuid(), NULL, '{}'),
  ('restore_event', 'cleanup', gen_random_uuid(), NULL, '{access_code}'),
  ('restore_league', 'cleanup', gen_random_uuid(), NULL, '{name}'),
  ('transfer_league_owner', 'coverage', gen_random_uuid(), gen_random_uuid(), '{owner}'),
  ('add_league_admin', 'coverage', gen_random_uuid(), gen_random_uuid(), '{admins}'),
  ('remove_league_admin', 'coverage', gen_random_uuid(), gen_random_uuid(), '{admins}')
) older(action, reason, actor, subject, fields);

SELECT throws_ok(format(
  'INSERT INTO site_admin_audit (action, reason, actor_id, subject_id, target_id, target_label, changed_fields)
   VALUES (''remove_player_link'', ''wrong_player'', %L, %L, gen_random_uuid(), %L, %L)',
  actor, subject, label, fields), '23514', NULL, description)
FROM (VALUES
  (NULL, gen_random_uuid(), '#184', '{}', 'actor required'),
  (gen_random_uuid(), NULL, '#184', '{}', 'subject required'),
  (gen_random_uuid(), gen_random_uuid(), NULL, '{}', 'label required'),
  (gen_random_uuid(), gen_random_uuid(), '#184', '{name}', 'no changed fields')
) invalid(actor, subject, label, fields, description);

SELECT * FROM finish();
ROLLBACK;
