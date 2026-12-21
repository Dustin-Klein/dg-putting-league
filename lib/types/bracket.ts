import type { Match, Participant, Stage, Group, Round } from 'brackets-model';
import type { Team } from './team';
import { groupRole, type BracketFormat, type GroupRole } from '@/lib/brackets/format';
import type { EventStatus } from './event';

/**
 * Lane for match assignment
 */
export interface Lane {
  id: string;
  event_id: string;
  label: string;
  maintenance_pending: boolean;
  status: 'idle' | 'occupied' | 'maintenance';
}

/**
 * Lane with current match assignment
 */
export interface LaneWithMatch extends Lane {
  current_match_id: number | null;
  current_match_number: number | null;
  current_match_status: number | null;
}

/**
 * Bracket data from brackets-manager
 */
export interface BracketData {
  stage: Stage;
  groups: Group[];
  rounds: Round[];
  matches: Match[];
  participants: Participant[];
}

export type ProgressionSourceOutcome = 'winner' | 'loser';

export interface ProgressionSource {
  sourceMatchId: number;
  sourceOutcome: ProgressionSourceOutcome;
}

export interface MatchProgressionSources {
  opponent1?: ProgressionSource;
  opponent2?: ProgressionSource;
}

/** A completed event's saved place, as paid out. */
export interface StoredPlacement {
  teamId: string;
  placement: number;
}

/**
 * Bracket with resolved team data
 */
export interface BracketWithTeams {
  bracket: BracketData;
  teams: Team[];
  participantTeamMap: Record<number, Team>;
  lanes: Lane[];
  laneMap: Record<string, string>;
  /** Admin view of a main event: its lanes lent to the second chance (not in `lanes`). */
  lentLanes?: LentLaneSummary[];
  eventStatus?: EventStatus;
  accessCode?: string;
  bracketFrameCount?: number;
  frameCountMap?: Record<number, number>;
  /** Matches with at least one overtime frame. */
  overtimeMatchIds?: number[];
  progressionSourceMap?: Record<number, MatchProgressionSources>;
  /** Admin view of a completed event; empty when it was completed without any. */
  storedPlacements?: StoredPlacement[];
}

/**
 * Match with display-ready data
 */
export interface MatchDisplayData {
  match: Match;
  team1?: Team;
  team2?: Team;
  roundName: string;
  groupName: string;
}

const GROUP_NAMES: Record<GroupRole, string> = {
  winners: "Winner's Bracket",
  losers: "Loser's Bracket",
  grand_final: 'Grand Final',
  main: 'Bracket',
  third_place: '3rd Place',
};

export function groupDisplayName(format: BracketFormat, groupNumber: number): string {
  const role = groupRole(format, groupNumber);
  return role ? GROUP_NAMES[role] : `Group ${groupNumber}`;
}

// Match status enum from brackets-model
export enum MatchStatus {
  Locked = 0,
  Waiting = 1,
  Ready = 2,
  Running = 3,
  Completed = 4,
  Archived = 5,
}

export function getStatusLabel(status: number): string {
  switch (status) {
    case MatchStatus.Locked:
      return 'Locked';
    case MatchStatus.Waiting:
      return 'Waiting';
    case MatchStatus.Ready:
      return 'Ready';
    case MatchStatus.Running:
      return 'In Progress';
    case MatchStatus.Completed:
      return 'Completed';
    case MatchStatus.Archived:
      return 'Archived';
    default:
      return 'Unknown';
  }
}

export function getStatusColor(status: number): string {
  switch (status) {
    case MatchStatus.Locked:
      return 'bg-muted text-foreground';
    case MatchStatus.Waiting:
      return 'bg-warning/15 text-warning';
    case MatchStatus.Ready:
      return 'bg-success/15 text-success';
    case MatchStatus.Running:
      return 'bg-info/15 text-info';
    case MatchStatus.Completed:
      return 'bg-muted text-muted-foreground';
    case MatchStatus.Archived:
      return 'bg-muted text-muted-foreground';
    default:
      return 'bg-muted text-muted-foreground';
  }
}

export interface LentLaneSummary {
  id: string;
  label: string;
  status: Lane['status'];
}

/** Lanes shared between a main event and its second chance, from one side (admin only). */
export interface LaneLoans {
  /** This event's side of the loan, or null when it has no second chance (or is none). */
  role: 'main' | 'second_chance' | null;
  partner_event_id: string | null;
  /** main: its lanes lent to the second chance; second chance: the lanes it borrowed. */
  lanes: Array<{ id: string; label: string; status: Lane['status']; after_match: boolean }>;
  /** main only: the second chance can still take lanes. */
  can_lend: boolean;
}
