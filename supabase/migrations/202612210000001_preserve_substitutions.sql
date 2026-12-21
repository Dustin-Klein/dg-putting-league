-- Reopening removes teams, and a later substitution can remove the incoming entry.
ALTER TABLE putting_league.team_member_substitutions
  ALTER COLUMN team_id DROP NOT NULL,
  ALTER COLUMN in_event_player_id DROP NOT NULL,
  DROP CONSTRAINT team_member_substitutions_team_id_fkey,
  DROP CONSTRAINT team_member_substitutions_in_event_player_id_fkey,
  ADD FOREIGN KEY (team_id) REFERENCES putting_league.teams(id) ON DELETE SET NULL,
  ADD FOREIGN KEY (in_event_player_id) REFERENCES putting_league.event_players(id) ON DELETE SET NULL;
