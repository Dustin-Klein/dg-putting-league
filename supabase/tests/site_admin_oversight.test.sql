BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_league, public, extensions;
SELECT no_plan();

SELECT col_type_is('putting_league', 'site_admin_audit', 'subject_id', 'uuid', 'subject is an account UUID');
SELECT col_is_null('putting_league', 'site_admin_audit', 'subject_id', 'subject is nullable');
SELECT column_privs_are('putting_league', 'site_admin_audit', 'subject_id', 'app_server', ARRAY['INSERT', 'SELECT']);
SELECT col_type_is('putting_league', 'site_admin_audit', 'target_label', 'text', 'target label is text');
SELECT col_is_null('putting_league', 'site_admin_audit', 'target_label', 'target label is nullable');
SELECT column_privs_are('putting_league', 'site_admin_audit', 'target_label', 'app_server', ARRAY['INSERT', 'SELECT']);
SELECT throws_ok($$
  INSERT INTO site_admin_audit (action, actor_id, target_id, reason, target_label, changed_fields)
  VALUES ('correct_player', gen_random_uuid(), gen_random_uuid(), 'typo', 'Private name', '{nickname}')
$$, '23514', NULL, 'player corrections cannot record names');
SELECT table_privs_are('app_private', 'active_user_emails', 'app_server', ARRAY['SELECT']);
SELECT table_privs_are('app_private', 'active_user_emails', 'anon', ARRAY[]::text[]);
SELECT table_privs_are('app_private', 'active_user_emails', 'authenticated', ARRAY[]::text[]);

SELECT lives_ok(format(
  'INSERT INTO site_admin_audit (action, actor_id, target_id, subject_id, reason, changed_fields)
   VALUES (%L, gen_random_uuid(), gen_random_uuid(), %L, %L, %L)',
  action, subject, reason, fields), action || ' ' || fields)
FROM (VALUES
  ('update_league', NULL, 'correction', '{name}'),
  ('update_league', NULL, 'cleanup', '{city}'),
  ('update_league', NULL, 'organizer_request', '{name,city}'),
  ('transfer_league_owner', gen_random_uuid(), 'security', '{owner}'),
  ('add_league_admin', gen_random_uuid(), 'coverage', '{admins}'),
  ('remove_league_admin', gen_random_uuid(), 'security', '{admins}'),
  ('delete_league', NULL, 'cleanup', '{}'),
  ('update_event', NULL, 'correction', '{event_date}'),
  ('update_event', NULL, 'correction', '{location}'),
  ('update_event', NULL, 'correction', '{event_date,location}'),
  ('delete_event', NULL, 'cleanup', '{}')
) AS valid(action, subject, reason, fields);

SELECT throws_ok(format(
  'INSERT INTO site_admin_audit (action, actor_id, target_id, subject_id, reason, changed_fields)
   VALUES (%L, %L, gen_random_uuid(), %L, %L, %L)',
  action, actor, subject, reason, fields), '23514', NULL, description)
FROM (VALUES
  ('update_league', gen_random_uuid(), NULL, 'cleanup', '{}', 'empty league patch'),
  ('update_league', gen_random_uuid(), NULL, 'cleanup', '{name,name}', 'duplicate fields'),
  ('update_league', gen_random_uuid(), NULL, 'cleanup', '{name,location}', 'mixed fields'),
  ('update_event', gen_random_uuid(), NULL, 'coverage', '{}', 'empty event patch'),
  ('update_event', gen_random_uuid(), NULL, 'cleanup', '{status}', 'event status'),
  ('update_event', gen_random_uuid(), NULL, 'typo', '{location}', 'player reason'),
  ('update_event', gen_random_uuid(), gen_random_uuid(), 'cleanup', '{location}', 'unrelated subject'),
  ('delete_league', NULL, NULL, 'cleanup', '{}', 'missing actor'),
  ('delete_event', gen_random_uuid(), NULL, 'cleanup', '{event_date}', 'delete fields'),
  ('add_league_admin', gen_random_uuid(), NULL, 'coverage', '{admins}', 'missing new admin'),
  ('remove_league_admin', gen_random_uuid(), NULL, 'security', '{admins}', 'missing removed admin'),
  ('transfer_league_owner', gen_random_uuid(), NULL, 'security', '{owner}', 'missing owner'),
  ('transfer_league_owner', gen_random_uuid(), gen_random_uuid(), 'coverage', '{admins}', 'wrong role field'),
  ('grant', gen_random_uuid(), gen_random_uuid(), 'security', '{}', 'subject on a legacy action'),
  ('bootstrap', NULL, gen_random_uuid(), 'security', '{}', 'subject on bootstrap')
) AS invalid(action, actor, subject, reason, fields, description);

SELECT throws_ok($$
  INSERT INTO site_admin_audit (action, actor_id, target_id, subject_id, reason, changed_fields)
  SELECT 'add_league_admin', id, gen_random_uuid(), id, 'security', '{admins}'
  FROM (SELECT gen_random_uuid() AS id) AS account
$$, '23514', NULL, 'cannot grant self a local role');

SELECT * FROM finish();
ROLLBACK;
