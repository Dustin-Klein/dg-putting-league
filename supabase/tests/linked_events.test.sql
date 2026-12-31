-- Linked events schema tests (plan 07, Decision 2). Run with: supabase test db

BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_league, public, extensions;

SELECT no_plan();

INSERT INTO putting_league.leagues (id, name) VALUES ('00000000-0000-0000-0000-00000008b001', 'Linked Events League');
INSERT INTO putting_league.events (id, league_id, event_date, lane_count, putt_distance_ft, access_code, status)
VALUES ('00000000-0000-0000-0000-00000008c001', '00000000-0000-0000-0000-00000008b001',
        '2026-01-01', 2, 25, 'linkparent1', 'completed');

-- ---------------------------------------------------------------------------
-- events_link_consistent: parent_event_id and link_type are set together
-- ---------------------------------------------------------------------------

SELECT throws_ok(
  $$ INSERT INTO putting_league.events (league_id, event_date, lane_count, putt_distance_ft, access_code, parent_event_id)
     VALUES ('00000000-0000-0000-0000-00000008b001', '2026-01-01', 2, 25, 'linknotype',
             '00000000-0000-0000-0000-00000008c001') $$,
  '23514', NULL, 'events_link_consistent rejects a parent without a link type'
);
SELECT throws_ok(
  $$ INSERT INTO putting_league.events (league_id, event_date, lane_count, putt_distance_ft, access_code, link_type)
     VALUES ('00000000-0000-0000-0000-00000008b001', '2026-01-01', 2, 25, 'linknoparent', 'second_chance') $$,
  '23514', NULL, 'events_link_consistent rejects a link type without a parent'
);
SELECT lives_ok(
  $$ INSERT INTO putting_league.events (id, league_id, event_date, lane_count, putt_distance_ft, access_code,
                                parent_event_id, link_type, team_size)
     VALUES ('00000000-0000-0000-0000-00000008c002', '00000000-0000-0000-0000-00000008b001',
             '2026-01-01', 2, 25, 'linkchild1', '00000000-0000-0000-0000-00000008c001', 'second_chance', 1) $$,
  'a linked event has both a parent and a link type'
);
SELECT is(
  (SELECT parent_event_id IS NULL AND link_type IS NULL FROM putting_league.events
   WHERE id = '00000000-0000-0000-0000-00000008c001'),
  true,
  'unlinked events have neither'
);

-- ---------------------------------------------------------------------------
-- events_one_second_chance_per_parent: other link types are not limited
-- ---------------------------------------------------------------------------

SELECT throws_ok(
  $$ INSERT INTO putting_league.events (league_id, event_date, lane_count, putt_distance_ft, access_code,
                                parent_event_id, link_type, team_size)
     VALUES ('00000000-0000-0000-0000-00000008b001', '2026-01-01', 2, 25, 'linkchild2',
             '00000000-0000-0000-0000-00000008c001', 'second_chance', 1) $$,
  '23505', NULL, 'a parent cannot have a second second-chance event'
);
SELECT lives_ok(
  $$ INSERT INTO putting_league.events (id, league_id, event_date, lane_count, putt_distance_ft, access_code,
                                parent_event_id, link_type)
     VALUES ('00000000-0000-0000-0000-00000008c00a', '00000000-0000-0000-0000-00000008b001', '2026-01-01', 2, 25,
             'linkside1', '00000000-0000-0000-0000-00000008c001', 'side') $$,
  'a parent with a second chance can still have a side event'
);
DELETE FROM putting_league.events WHERE id = '00000000-0000-0000-0000-00000008c00a';

-- ---------------------------------------------------------------------------
-- bracket format: each format's extra match only exists for that format
-- ---------------------------------------------------------------------------

SELECT throws_ok(
  $$ INSERT INTO putting_league.events (league_id, event_date, lane_count, putt_distance_ft, access_code,
                                bracket_format, double_grand_final)
     VALUES ('00000000-0000-0000-0000-00000008b001', '2026-01-01', 2, 25, 'formatse1', 'single_elimination', true) $$,
  '23514', NULL, 'single elimination has no grand-final reset'
);
SELECT throws_ok(
  $$ INSERT INTO putting_league.events (league_id, event_date, lane_count, putt_distance_ft, access_code,
                                third_place_match)
     VALUES ('00000000-0000-0000-0000-00000008b001', '2026-01-01', 2, 25, 'formatde1', true) $$,
  '23514', NULL, 'double elimination has no third-place match'
);
SELECT lives_ok(
  $$ INSERT INTO putting_league.events (league_id, event_date, lane_count, putt_distance_ft, access_code,
                                bracket_format, double_grand_final, third_place_match)
     VALUES ('00000000-0000-0000-0000-00000008b001', '2026-01-01', 2, 25, 'formatse2', 'single_elimination', false, true) $$,
  'single elimination with a third-place match'
);

-- ---------------------------------------------------------------------------
-- events_no_self_link
-- ---------------------------------------------------------------------------

SELECT throws_ok(
  $$ UPDATE putting_league.events
     SET parent_event_id = id, link_type = 'side'
     WHERE id = '00000000-0000-0000-0000-00000008c001' $$,
  '23514', NULL, 'events_no_self_link rejects an event linked to itself'
);
SELECT throws_ok(
  $$ INSERT INTO putting_league.events (id, league_id, event_date, lane_count, putt_distance_ft, access_code,
                                parent_event_id, link_type)
     VALUES ('00000000-0000-0000-0000-00000008c009', '00000000-0000-0000-0000-00000008b001',
             '2026-01-01', 2, 25, 'linkself', '00000000-0000-0000-0000-00000008c009', 'makeup') $$,
  '23514', NULL, 'events_no_self_link rejects a self link on insert'
);

-- ---------------------------------------------------------------------------
-- parent_event_id is ON DELETE RESTRICT
-- ---------------------------------------------------------------------------

SELECT throws_ok(
  $$ DELETE FROM putting_league.events WHERE id = '00000000-0000-0000-0000-00000008c001' $$,
  '23503', NULL, 'deleting a parent with a linked event is refused (RESTRICT, not CASCADE)'
);
SELECT is(
  (SELECT count(*)::int FROM putting_league.events WHERE id = '00000000-0000-0000-0000-00000008c002'),
  1,
  'the linked event survives the refused delete'
);

SELECT lives_ok(
  $$ DELETE FROM putting_league.events WHERE id = '00000000-0000-0000-0000-00000008c002' $$,
  'a linked event can be deleted on its own'
);
SELECT lives_ok(
  $$ DELETE FROM putting_league.events WHERE id = '00000000-0000-0000-0000-00000008c001' $$,
  'the parent can be deleted once it has no linked events'
);

-- Deleting the league removes parent and child in one statement, which RESTRICT allows.
INSERT INTO putting_league.events (id, league_id, event_date, lane_count, putt_distance_ft, access_code, status)
VALUES ('00000000-0000-0000-0000-00000008c003', '00000000-0000-0000-0000-00000008b001',
        '2026-01-01', 2, 25, 'linkparent2', 'completed');
INSERT INTO putting_league.events (id, league_id, event_date, lane_count, putt_distance_ft, access_code,
                           parent_event_id, link_type)
VALUES ('00000000-0000-0000-0000-00000008c004', '00000000-0000-0000-0000-00000008b001',
        '2026-01-01', 2, 25, 'linkchild2', '00000000-0000-0000-0000-00000008c003', 'second_chance');
SELECT lives_ok(
  $$ DELETE FROM putting_league.leagues WHERE id = '00000000-0000-0000-0000-00000008b001' $$,
  'deleting the league still cascades to linked events'
);

-- ---------------------------------------------------------------------------
-- lane_loans: server-only
-- ---------------------------------------------------------------------------

SELECT table_privs_are('putting_league', 'lane_loans', r, ARRAY[]::text[])
FROM unnest(ARRAY['anon', 'authenticated']) AS r;
SELECT table_privs_are('putting_league', 'lane_loans', 'app_server', ARRAY['DELETE', 'INSERT', 'SELECT', 'UPDATE']);

-- ---------------------------------------------------------------------------
-- second_chance_declines: server-only
-- ---------------------------------------------------------------------------

SELECT table_privs_are('putting_league', 'second_chance_declines', r, ARRAY[]::text[])
FROM unnest(ARRAY['anon', 'authenticated']) AS r;
SELECT table_privs_are('putting_league', 'second_chance_declines', 'app_server', ARRAY['DELETE', 'INSERT', 'SELECT', 'UPDATE']);
SELECT ok(relrowsecurity, 'second_chance_declines has RLS enabled')
FROM pg_class WHERE oid = 'putting_league.second_chance_declines'::regclass;
SELECT policies_are('putting_league', 'second_chance_declines', ARRAY[]::name[]);

SELECT * FROM finish();
ROLLBACK;
