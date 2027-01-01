import type { EventStatus } from './event';

/** Which event of a main event / second chance pair; an event with no link is 'main'. */
export type BoardEvent = 'main' | 'second_chance';

/** What every lane is doing right now. Public: never holds access codes, emails or payments. */
export interface LaneBoard {
  /** League name. */
  title: string;
  /** The requested event. */
  event: BoardEvent;
  event_status: EventStatus;
  /** Set only while the partner event is in bracket play. */
  partner_event_id: string | null;
  /** In numeric label order. */
  lanes: LaneBoardLane[];
  on_deck: LaneBoardOnDeck[];
}

export interface LaneBoardOnDeck {
  event: BoardEvent;
  position: 1 | 2;
  /** Full names. */
  teams: [string[], string[]];
  /** Parallel to teams: each player's `short_name`. */
  short_teams?: [string[], string[]];
  /** Parallel to teams, in the same slot order. */
  player_numbers?: [(number | null)[], (number | null)[]];
}

export interface LaneBoardLane {
  id: string;
  label: string;
  maintenance: boolean;
  lent: 'now' | 'after_match' | null;
  /** Null when the lane is open. */
  match: LaneBoardMatch | null;
}

export interface LaneBoardMatch {
  id: number;
  event: BoardEvent;
  status: 'called' | 'playing';
  round_name: string;
  regulation_frames: number;
  sides: [LaneBoardSide, LaneBoardSide];
  /** Frames with at least one score, in order. */
  frames: LaneBoardFrame[];
}

export interface LaneBoardFrame {
  number: number;
  overtime: boolean;
  /** Keyed by event_player_id. */
  scores: Record<string, { points: number; perfect: boolean }>;
}

export interface LaneBoardSide {
  /** The match's stored score, which a manual score can make differ from the frames. */
  score: number | null;
  /** In slot order; `id` is the event_player_id. */
  players: LaneBoardPlayer[];
}

export interface LaneBoardPlayer {
  id: string;
  player_id: string;
  name: string;
  /** "C. Baker", or the full name when that would name two players of the night. Missing in older payloads. */
  short_name?: string;
  player_number?: number | null;
}
