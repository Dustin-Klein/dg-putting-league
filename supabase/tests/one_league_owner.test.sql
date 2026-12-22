BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET search_path = putting_league, public, extensions;
SELECT plan(3);

INSERT INTO auth.users (id) VALUES (gen_random_uuid()) RETURNING id AS first_user \gset
INSERT INTO auth.users (id) VALUES (gen_random_uuid()) RETURNING id AS second_user \gset
INSERT INTO putting_league.leagues (name) VALUES ('Owner test') RETURNING id AS league \gset
INSERT INTO putting_league.league_admins (league_id, user_id) VALUES
  (:'league', :'first_user'), (:'league', :'second_user');
SELECT is((SELECT count(*) FROM putting_league.league_admins WHERE league_id = :'league' AND role = 'owner'),
  0::bigint, 'a league can have admins without an owner');
UPDATE putting_league.league_admins SET role = 'owner' WHERE user_id = :'first_user';
SELECT throws_ok(format('UPDATE putting_league.league_admins SET role = ''owner'' WHERE user_id = %L', :'second_user'),
  '23505', NULL, 'a second owner is rejected');
INSERT INTO putting_league.leagues (name) VALUES ('Another league') RETURNING id AS other \gset
SELECT lives_ok(format('INSERT INTO putting_league.league_admins (league_id, user_id, role) VALUES (%L, %L, ''owner'')',
  :'other', :'first_user'), 'one account can own multiple leagues');

SELECT * FROM finish();
ROLLBACK;
