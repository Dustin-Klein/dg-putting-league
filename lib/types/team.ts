import type { EventPlayer } from './player';

/**
 * How bracket teams are drawn. Orthogonal to team size.
 * - random_pairing: one Pool A + one Pool B player per team (doubles); one team per player at size 1
 * - random_flat: shuffle every entrant and chunk into teams of team_size; no pools
 * - manual: the organizer builds the teams; no pools
 */
export type TeamAssignment = 'random_pairing' | 'random_flat' | 'manual';

/**
 * Team member assignment. Members render in `slot` order; a pool label, when the
 * event drew from pools, comes from `event_player.pool`.
 */
export interface TeamMember {
  team_id: string;
  event_player_id: string;
  slot: number;
  joined_at: string;
  event_player: EventPlayer;
}

/**
 * Team in an event bracket
 */
export interface Team {
  id: string;
  event_id: string;
  seed: number;
  pool_combo: string;
  created_at: string;
  team_members: TeamMember[];
  /** Players swapped onto the team during bracket play, oldest first. */
  substitutions?: TeamSubstitution[];
}

export interface TeamSubstitution {
  slot: number;
  /** Admin-only. */
  out_player_id?: string;
  out_player_name: string;
  in_event_player_id: string | null;
  reason: 'missed_registration' | 'left_early' | 'injury' | 'wrong_player';
  created_at: string;
}

/**
 * One member of a previewed or submitted team. `slot` (1..team size) is the
 * member's position: render order, and Pool A = 1 / Pool B = 2 for pool-paired doubles.
 */
export interface TeamMemberPairing {
  eventPlayerId: string;
  slot: number;
}

/**
 * A team as previewed and as submitted at bracket start. The server recomputes
 * seed, poolCombo and combinedScore from the members.
 */
export interface TeamPairing {
  seed: number;
  poolCombo: string;
  combinedScore: number;
  members: TeamMemberPairing[];
}

/**
 * A player as the team preview shows them: server-computed score, a pool only for
 * the random doubles draw, and the entry's zone snapshot (null without handicaps).
 */
export interface TeamPreviewPlayer {
  eventPlayerId: string;
  playerName: string;
  pfaScore: number;
  scoringMethod: 'qualification' | 'pfa' | 'default';
  pool: 'A' | 'B' | null;
  zone: number | null;
  puttDistanceFt: number | null;
}

/**
 * Team preview response. `teamPairings` is the server's draw, or empty under manual
 * assignment, where the organizer builds the teams from `players`.
 */
export interface TeamPreview {
  /** Ranking inputs for a qualification draw, echoed at bracket start. */
  qualificationRevision?: string;
  teamSize: number;
  teamAssignment: TeamAssignment;
  players: TeamPreviewPlayer[];
  teamPairings: TeamPairing[];
  /** Registration was reopened keeping the announced teams: how many were kept. */
  keptTeamCount?: number;
  /** With kept teams: seeds of the teams formed from new players. */
  newTeamSeeds?: number[];
}
