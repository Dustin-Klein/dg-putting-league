-- bracket_match.score_override_by holds an admin's auth user ID; keep override audit fields server-only.
--
-- Rollback: supabase/rollbacks/202701010000001_private_score_override.down.sql

REVOKE SELECT ON putting_league.bracket_match FROM anon, authenticated;

GRANT SELECT (
  id, stage_id, group_id, round_id, number, child_count, status,
  opponent1, opponent2, lane_id, lane_assigned_at, event_id,
  created_at, updated_at, score_override_1, score_override_2
) ON putting_league.bracket_match TO anon, authenticated;
