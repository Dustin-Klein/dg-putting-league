import type { Player } from './player';
import type { EventStatus } from './event';

/** Another member of the player's team. */
export interface PlayerTeammate {
  name: string;
  player_number: number;
}

/**
 * Single event participation record for a player (completed events)
 */
export interface PlayerEventHistory {
  eventId: string;
  eventDate: string;
  leagueId: string;
  leagueName: string;
  eventLocation: string | null;
  pool: 'A' | 'B' | null;
  placement: number | null;
  wins: number;
  losses: number;
  teammateId: string | null;
  teammateName: string | null;
  teammates: PlayerTeammate[]; // in slot order
  seed: number | null;
}

/**
 * Ongoing event participation (non-completed events)
 */
export interface PlayerOngoingEvent {
  eventId: string;
  eventDate: string;
  leagueId: string;
  leagueName: string;
  eventLocation: string | null;
  eventStatus: EventStatus;
  pool: 'A' | 'B' | null;
  teammateId: string | null;
  teammateName: string | null;
  teammates: PlayerTeammate[]; // in slot order
  seed: number | null;
}

/**
 * Aggregate statistics for a player
 */
export interface PlayerStatistics {
  eventsPlayed: number;
  totalWins: number;
  totalLosses: number;
  winRate: number;
  perFrameAverage: number | null;
  perfectMatches: number;
  firstPlaceFinishes: number;
  topThreeFinishes: number;
}

/**
 * Completed events and league-specific pool preference
 */
export interface PlayerLeagueStatistics {
  firstEventDate: string | null;   // completed events only, YYYY-MM-DD
  latestEventDate: string | null;
  isCurrent: boolean;
  perfectMatches: number;
  firstPlaceFinishes: number;
  topThreeFinishes: number;
  makeRateByDistance: PlayerMakeRateByDistance[];
  leagueId: string;
  leagueName: string;
  eventsPlayed: number;
  totalWins: number;
  totalLosses: number;
  perFrameAverage: number | null;   // points per frame, this league only
  defaultPool: 'A' | 'B' | null;    // league_player_settings for this league
}

export interface PlayerMakeRateByDistance {
  distanceFt: number;               // whole feet
  puttsMade: number;
  puttsAttempted: number;           // frames × 3
}

export interface PlayerProfile {
  leagues: PlayerLeagueStatistics[];
  makeRateByDistance: PlayerMakeRateByDistance[];
  player: Player;
  statistics: PlayerStatistics;
  eventHistory: PlayerEventHistory[];
  ongoingEvents: PlayerOngoingEvent[];
}
