BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_league, public, extensions;
SELECT plan(9);
SELECT col_not_null('putting_league', 'leagues', 'history_verified', 'verification is required');
SELECT col_default_is('putting_league', 'leagues', 'history_verified', 'false', 'unverified by default');
SELECT col_is_pk('putting_league', 'league_player_settings', ARRAY['league_id','player_id']::name[], 'one setting per pair');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'league_player_settings'::regclass), 'RLS enabled');
SELECT table_privs_are('putting_league', 'league_player_settings', 'anon', ARRAY[]::text[]);
SELECT table_privs_are('putting_league', 'league_player_settings', 'authenticated', ARRAY[]::text[]);
SELECT throws_ok($$
  INSERT INTO site_admin_audit(action, target_id, reason, changed_fields)
  VALUES ('verify_league_history', gen_random_uuid(), 'correction', '{history_verified}')
$$, '23514', NULL, 'verification requires an actor');
SELECT throws_ok($$
  INSERT INTO site_admin_audit(action, actor_id, target_id, reason, changed_fields)
  VALUES ('unverify_league_history', gen_random_uuid(), gen_random_uuid(), 'coverage', '{name}')
$$, '23514', NULL, 'unverification requires the correct field');
SELECT lives_ok($$
  INSERT INTO site_admin_audit(action, actor_id, target_id, reason, changed_fields)
  VALUES ('verify_league_history', gen_random_uuid(), gen_random_uuid(), 'coverage', '{history_verified}')
$$, 'valid verification');
SELECT * FROM finish();
ROLLBACK;
