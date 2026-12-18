import type {
  PlayerLeagueStatistics,
  PlayerMakeRateByDistance,
} from '@/lib/types/player-statistics';
import { parseLocalDate } from '@/lib/utils/date-utils';
import { format } from 'date-fns';

export const DASH = '–';

export function formatPercent(fraction: number | null): string {
  return fraction === null ? DASH : `${(fraction * 100).toFixed(1)}%`;
}

export function formatPpf(value: number | null): string {
  return value === null ? DASH : value.toFixed(3);
}

export function winFraction(wins: number, losses: number): number | null {
  return wins + losses > 0 ? wins / (wins + losses) : null;
}

export function makeFraction(row: PlayerMakeRateByDistance | undefined): number | null {
  return row && row.puttsAttempted > 0 ? row.puttsMade / row.puttsAttempted : null;
}

/** The distance with the most putts: the league's usual distance, since leagues carry no distance field. */
export function mainDistance(rows: PlayerMakeRateByDistance[]): PlayerMakeRateByDistance | undefined {
  return rows.reduce<PlayerMakeRateByDistance | undefined>(
    (best, row) => (!best || row.puttsAttempted > best.puttsAttempted ? row : best),
    undefined
  );
}

/** 'mixed' when 2+ played leagues: points per frame depend on each league's distance and bonus setting. */
export type CareerPpf = number | null | 'mixed';

export function careerPpf(perFrameAverage: number | null, leagues: PlayerLeagueStatistics[]): CareerPpf {
  return playedLeagues(leagues).length > 1 ? 'mixed' : perFrameAverage;
}

export function playedLeagues(leagues: PlayerLeagueStatistics[]): PlayerLeagueStatistics[] {
  return leagues.filter((league) => league.eventsPlayed > 0);
}

export function formatLeagueDates(league: PlayerLeagueStatistics): string | null {
  const { firstEventDate: first, latestEventDate: latest } = league;
  if (!first || !latest) return null;
  const start = parseLocalDate(first);
  const end = parseLocalDate(latest);
  if (first === latest) return format(end, 'MMM d, yyyy');
  const startFormat = start.getFullYear() === end.getFullYear() ? 'MMM d' : 'MMM d, yyyy';
  return `${format(start, startFormat)} – ${format(end, 'MMM d, yyyy')}`;
}
