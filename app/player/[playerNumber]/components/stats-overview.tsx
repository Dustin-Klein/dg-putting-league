'use client';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDistanceFt } from '@/components/zone-badge';
import type {
  PlayerLeagueStatistics,
  PlayerMakeRateByDistance,
  PlayerStatistics,
} from '@/lib/types/player-statistics';

interface StatsOverviewProps {
  statistics: PlayerStatistics;
  leagues?: PlayerLeagueStatistics[];
  makeRateByDistance?: PlayerMakeRateByDistance[];
}

export function StatsOverview({ statistics, leagues = [], makeRateByDistance = [] }: StatsOverviewProps) {
  const playedLeagues = leagues.filter((league) => league.eventsPlayed > 0);

  const formatPercent = (value: number): string => {
    return `${(value * 100).toFixed(1)}%`;
  };

  const formatPFA = (value: number | null): string => {
    if (value === null) return '-';
    return value.toFixed(3);
  };

  return (
    <section aria-labelledby="stats-heading" className="flex flex-col gap-3">
      <h2 id="stats-heading" className="text-xl font-bold">Statistics</h2>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
        <StatCard
          title="Events Played"
          value={statistics.eventsPlayed.toString()}
        />
        <StatCard
          title="Win Rate"
          value={formatPercent(statistics.winRate)}
          subtitle={`${statistics.totalWins}W - ${statistics.totalLosses}L`}
        />
        {/* Points per frame depend on each league's distance and bonus setting, so they are not combined. */}
        {playedLeagues.length <= 1 && (
          <StatCard
            title="Per-Frame Average"
            value={formatPFA(statistics.perFrameAverage)}
          />
        )}
        <StatCard
          title="Perfect Matches"
          value={statistics.perfectMatches.toString()}
          subtitle="All 3-putt frames"
        />
        <StatCard
          title="1st Place Finishes"
          value={statistics.firstPlaceFinishes.toString()}
        />
        <StatCard
          title="Top 3 Finishes"
          value={statistics.topThreeFinishes.toString()}
        />
      </div>

      {playedLeagues.length >= 2 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-base font-bold">By league</h3>
          <div className="rounded-2xl border bg-card overflow-hidden">
            <Table className="text-[15px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-full px-2 pl-4 sm:pl-5">League</TableHead>
                  <TableHead className="px-2 text-right">Events</TableHead>
                  <TableHead className="px-2 text-right">W–L</TableHead>
                  <TableHead className="px-2 pr-4 text-right sm:pr-5">
                    <abbr title="Per-Frame Average" className="no-underline">PFA</abbr>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {playedLeagues.map((league) => (
                  <TableRow key={league.leagueId}>
                    <TableCell className="px-2 py-3 pl-4 font-medium whitespace-normal break-words sm:pl-5">
                      {league.leagueName}
                    </TableCell>
                    <TableCell className="px-2 py-3 text-right tabular-nums">{league.eventsPlayed}</TableCell>
                    <TableCell className="px-2 py-3 text-right tabular-nums">
                      {league.totalWins}–{league.totalLosses}
                    </TableCell>
                    <TableCell className="px-2 py-3 pr-4 text-right tabular-nums sm:pr-5">
                      {formatPFA(league.perFrameAverage)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {makeRateByDistance.length > 0 && (
        <div className="flex flex-col gap-2 rounded-2xl border bg-card p-5">
          <h3 className="text-base font-bold">Make % by distance</h3>
          <p className="text-xs text-muted-foreground">All leagues, distances with at least 30 putts.</p>
          {makeRateByDistance.map((row) => {
            const pct = row.puttsAttempted > 0 ? (row.puttsMade / row.puttsAttempted) * 100 : 0;
            return (
              <div key={row.distanceFt} className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-3 py-0.5">
                <span className="text-sm font-semibold tabular-nums">{formatDistanceFt(row.distanceFt)} ft</span>
                <div className="h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <div className="h-full rounded-full bg-foreground" style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
                <span className="text-right">
                  <span className="font-score text-[22px] font-bold tabular-nums">{pct.toFixed(1)}%</span>
                  <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">
                    {row.puttsMade}/{row.puttsAttempted}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

interface StatCardProps {
  title: string;
  value: string;
  subtitle?: string;
}

function StatCard({ title, value, subtitle }: StatCardProps) {
  return (
    <div className="flex flex-col gap-1 rounded-[14px] border bg-card p-4">
      <span className="text-[13px] font-semibold text-muted-foreground">{title}</span>
      <span className="font-score text-[38px] leading-none font-bold tabular-nums">{value}</span>
      {subtitle && <span className="text-xs text-muted-foreground">{subtitle}</span>}
    </div>
  );
}
