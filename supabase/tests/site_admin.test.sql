BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_league, public, extensions;
SELECT no_plan();

SELECT table_privs_are('putting_league', 'site_admins', 'anon', ARRAY[]::text[]);
SELECT table_privs_are('putting_league', 'site_admins', 'authenticated', ARRAY[]::text[]);
SELECT table_privs_are('putting_league', 'site_admin_audit', 'anon', ARRAY[]::text[]);
SELECT table_privs_are('putting_league', 'site_admin_audit', 'authenticated', ARRAY[]::text[]);
SELECT is_empty(
  $$SELECT c.relname || '.' || a.attname FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.oid IN ('putting_league.site_admins'::regclass, 'putting_league.site_admin_audit'::regclass)
      AND (has_column_privilege('anon', c.oid, a.attnum, 'SELECT')
        OR has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT'))$$,
  'no client column reads on role or audit data'
);
SELECT table_privs_are('putting_league', 'site_admins', 'app_server', ARRAY['DELETE', 'SELECT']);
SELECT table_privs_are('putting_league', 'site_admin_audit', 'app_server', ARRAY['SELECT']);
SELECT column_privs_are('putting_league', 'site_admins', 'user_id', 'app_server', ARRAY['INSERT', 'SELECT']);
SELECT column_privs_are('putting_league', 'site_admins', 'granted_at', 'app_server', ARRAY['SELECT']);
SELECT column_privs_are('putting_league', 'site_admin_audit', 'created_at', 'app_server', ARRAY['SELECT']);
SELECT column_privs_are('putting_league', 'site_admin_audit', 'id', 'app_server', ARRAY['SELECT']);
SELECT ok(NOT has_sequence_privilege('app_server', 'putting_league.site_admin_audit_id_seq', 'UPDATE'),
  'app server cannot reset audit sequence');
SELECT fk_ok('putting_league', 'site_admins', 'user_id', 'auth', 'users', 'id');

SELECT * FROM finish();
ROLLBACK;
