/** One player's qualification frames as an event admin edits them. */
export interface EntryQualification {
  event_player_id: string;
  frame_count: number;
  bonus_point_enabled: boolean;
  /** Everyone's shared distance; null on events where entries qualify from their own. Sent back on save. */
  qualification_distance_ft: number | null;
  putt_distance_ft: number;
  frames: Array<{ frame_number: number; putts_made: number; points_earned: number }>;
}
