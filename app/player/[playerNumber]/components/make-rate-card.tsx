'use client';

import { formatDistanceFt } from '@/components/zone-badge';
import { cn } from '@/lib/utils/utils';
import type { PlayerLeagueStatistics, PlayerMakeRateByDistance } from '@/lib/types/player-statistics';
import { formatPercent, makeFraction } from './profile-format';

interface MakeRateCardProps {
  makeRateByDistance: PlayerMakeRateByDistance[];
  league: PlayerLeagueStatistics | null;
}

/** Career make % per distance, with a tick for the current league where it has enough putts. */
export function MakeRateCard({ makeRateByDistance, league }: MakeRateCardProps) {
  if (makeRateByDistance.length === 0) return null;

  return (
    <section aria-labelledby="make-rate-heading" className="flex flex-col rounded-2xl border bg-card p-5">
      <h2 id="make-rate-heading" className="text-base font-bold">Make % by distance</h2>
      <div className="mt-2 mb-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2 w-3.5 rounded-xs bg-muted-foreground" />
          Career, all leagues
        </span>
        {league && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3 w-0.5 bg-success" />
            This season
          </span>
        )}
      </div>
      <ul className="flex flex-col gap-4">
        {makeRateByDistance.map((row) => {
          const career = makeFraction(row) ?? 0;
          const seasonRow = league?.makeRateByDistance.find((r) => r.distanceFt === row.distanceFt);
          const season = makeFraction(seasonRow);
          const distance = `${formatDistanceFt(row.distanceFt)} ft`;
          return (
            <li key={row.distanceFt} className="flex flex-col">
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <span className="font-score text-xl font-bold">{distance}</span>
                <span className="font-score text-[22px] font-bold tabular-nums">
                  {formatPercent(career)}{' '}
                  <span className="font-sans text-xs font-normal text-muted-foreground">
                    {row.puttsMade}/{row.puttsAttempted}
                  </span>
                </span>
              </div>
              <div
                role="img"
                aria-label={
                  season !== null
                    ? `${distance}: career ${formatPercent(career)}, this season ${formatPercent(season)}`
                    : `${distance}: career ${formatPercent(career)}`
                }
                className="relative h-2.5 rounded-full bg-muted"
              >
                <div className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground" style={{ width: `${Math.min(100, career * 100)}%` }} />
                {season !== null && (
                  <div
                    data-testid={`season-tick-${row.distanceFt}`}
                    className="absolute -inset-y-1 -ml-px w-[3px] rounded-xs bg-success"
                    style={{ left: `${Math.min(100, season * 100)}%` }}
                  />
                )}
              </div>
              {league && (
                <p className={cn('mt-1.5 text-xs', season !== null ? 'text-success' : 'text-muted-foreground')}>
                  {season !== null && seasonRow
                    ? `This season ${formatPercent(season)} (${seasonRow.puttsMade}/${seasonRow.puttsAttempted}) · ${formatDelta(season - career)}`
                    : 'This season: under 30 putts'}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-3.5 text-[11px] text-muted-foreground">Distances with at least 30 putts.</p>
    </section>
  );
}

function formatDelta(fraction: number): string {
  const points = fraction * 100;
  return `${points >= 0 ? '+' : '−'}${Math.abs(points).toFixed(1)}`;
}
