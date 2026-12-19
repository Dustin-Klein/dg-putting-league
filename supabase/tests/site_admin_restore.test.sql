BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_league, public, extensions;
SELECT no_plan();

SELECT lives_ok(format(
  'INSERT INTO site_admin_audit (action, actor_id, target_id, reason, changed_fields)
   VALUES (%L, gen_random_uuid(), gen_random_uuid(), ''correction'', %L)',
  action, fields), action || ' ' || fields)
FROM (VALUES
  ('restore_event', '{}'), ('restore_event', '{access_code}'),
  ('restore_league', '{}'), ('restore_league', '{access_code}'),
  ('restore_league', '{name}'), ('restore_league', '{name,access_code}')
) AS allowed(action, fields);

SELECT throws_ok(format(
  'INSERT INTO site_admin_audit (action, actor_id, target_id, reason, changed_fields)
   VALUES (%L, gen_random_uuid(), gen_random_uuid(), ''correction'', %L)',
  action, fields), '23514', NULL, action || ' rejects ' || fields)
FROM (VALUES
  ('restore_event', '{name}'), ('restore_event', '{name,access_code}'),
  ('restore_league', '{city}'), ('restore_league', '{access_code,name}')
) AS denied(action, fields);

SELECT * FROM finish();
ROLLBACK;
