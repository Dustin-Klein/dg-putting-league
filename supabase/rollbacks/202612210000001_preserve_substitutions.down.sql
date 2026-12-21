-- Revert application first. The old schema cannot retain history without both references.
BEGIN;
LOCK TABLE putting_league.team_member_substitutions IN ACCESS EXCLUSIVE MODE;

DELETE FROM putting_league.team_member_substitutions
WHERE team_id IS NULL OR in_event_player_id IS NULL;

ALTER TABLE putting_league.team_member_substitutions
  ALTER COLUMN team_id SET NOT NULL,
  ALTER COLUMN in_event_player_id SET NOT NULL,
  DROP CONSTRAINT team_member_substitutions_team_id_fkey,
  DROP CONSTRAINT team_member_substitutions_in_event_player_id_fkey,
  ADD FOREIGN KEY (team_id) REFERENCES putting_league.teams(id) ON DELETE CASCADE,
  ADD FOREIGN KEY (in_event_player_id) REFERENCES putting_league.event_players(id) ON DELETE CASCADE;
COMMIT;
