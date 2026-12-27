CREATE INDEX idx_frame_results_match_frame_player
  ON putting_league.frame_results (match_frame_id, event_player_id);
