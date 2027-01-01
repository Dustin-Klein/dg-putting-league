-- Nullable frame-revision digest recorded when an organizer confirms a player's
-- starting zone from shared-distance qualification at this event.
-- Server-only: putting_league.event_players uses column-level SELECT grants
-- (and is not published to Realtime), so omitting a grant keeps this column
-- invisible to anon and authenticated.
--
-- Rollback: supabase/rollbacks/202701010000000_starting_zone_revision.down.sql

ALTER TABLE putting_league.event_players
  ADD COLUMN starting_zone_revision text;
