-- Knocked-out players who told the organizer they don't want to play a second chance.
-- event_id is the second chance, never its main event. Server-only: RLS with no policies
-- and no client grants.
--
-- Rollback: supabase/rollbacks/202612310000000_second_chance_declines.down.sql

CREATE TABLE putting_league.second_chance_declines (
  event_id   uuid NOT NULL REFERENCES putting_league.events(id) ON DELETE CASCADE,
  player_id  uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, player_id)
);

CREATE INDEX idx_second_chance_declines_player ON putting_league.second_chance_declines(player_id);

ALTER TABLE putting_league.second_chance_declines ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON putting_league.second_chance_declines FROM anon, authenticated;
-- UPDATE: deletion copies read the rows with FOR UPDATE.
GRANT SELECT, INSERT, UPDATE, DELETE ON putting_league.second_chance_declines TO app_server;
