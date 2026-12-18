'use client';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { PoolBadge } from '@/components/pool-badge';
import { cn } from '@/lib/utils/utils';
import type { PlayerLeagueStatistics, PlayerStatistics } from '@/lib/types/player-statistics';
import { DASH, formatLeagueDates, formatPercent, formatPpf, playedLeagues, winFraction, type CareerPpf } from './profile-format';

interface SeasonsTabProps {
  statistics: PlayerStatistics;
  leagues: PlayerLeagueStatistics[];
  careerPpf: CareerPpf;
}

const num = 'px-3 py-3 text-right tabular-nums';

/** One row per played league in service order (current first, then newest), plus a career total. */
export function SeasonsTab({ statistics, leagues, careerPpf }: SeasonsTabProps) {
  const rows = playedLeagues(leagues);

  return (
    <section aria-labelledby="seasons-heading" className="overflow-hidden rounded-2xl border bg-card">
      <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 border-b px-4 py-3.5 md:px-5">
        <h2 id="seasons-heading" className="text-[15px] font-semibold">Seasons and leagues</h2>
        <span className="text-xs text-muted-foreground">Newest first · Pool is the default pool in that league</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-3.5 text-sm text-muted-foreground md:px-5">No events played yet.</p>
      ) : (
        <Table className="min-w-[640px] text-sm">
          <TableHeader>
            <TableRow>
              <TableHead className="px-3 pl-4 md:pl-5">League</TableHead>
              <TableHead className="px-3 text-right">Events</TableHead>
              <TableHead className="px-3 text-right">W–L</TableHead>
              <TableHead className="px-3 text-right">
                <abbr title="Points per frame" className="no-underline">PPF</abbr>
              </TableHead>
              <TableHead className="px-3 text-center">Pool</TableHead>
              <TableHead className="px-3 text-right">1st</TableHead>
              <TableHead className="px-3 pr-4 text-right md:pr-5">Top 3</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((league) => {
              const dates = formatLeagueDates(league);
              return (
                <TableRow key={league.leagueId} className={cn(league.isCurrent && 'bg-success/5')}>
                  <TableHead scope="row" className="h-auto px-3 py-3 pl-4 text-left font-medium whitespace-normal text-foreground md:pl-5">
                    <span className="block">{league.leagueName}</span>
                    <span className={cn('block text-xs', league.isCurrent ? 'font-semibold text-success' : 'font-normal text-muted-foreground')}>
                      {[league.isCurrent ? 'Current season' : null, dates].filter(Boolean).join(' · ')}
                    </span>
                  </TableHead>
                  <TableCell className={num}>{league.eventsPlayed}</TableCell>
                  <TableCell className={num}>
                    {league.totalWins}–{league.totalLosses}
                  </TableCell>
                  <TableCell className={num}>{formatPpf(league.perFrameAverage)}</TableCell>
                  <TableCell className="px-3 py-3 text-center">
                    {league.defaultPool ? <PoolBadge pool={league.defaultPool} /> : DASH}
                  </TableCell>
                  <TableCell className={num}>{league.firstPlaceFinishes}</TableCell>
                  <TableCell className={cn(num, 'pr-4 md:pr-5')}>{league.topThreeFinishes}</TableCell>
                </TableRow>
              );
            })}
            <TableRow className="bg-muted font-bold hover:bg-muted">
              <TableHead scope="row" className="h-auto px-3 py-3 pl-4 text-left font-bold text-foreground md:pl-5">
                Career{' '}
                <span className="text-xs font-normal text-muted-foreground">
                  {formatPercent(winFraction(statistics.totalWins, statistics.totalLosses))} win
                </span>
              </TableHead>
              <TableCell className={num}>{statistics.eventsPlayed}</TableCell>
              <TableCell className={num}>
                {statistics.totalWins}–{statistics.totalLosses}
              </TableCell>
              <TableCell className={num}>
                {careerPpf === 'mixed' ? (
                  <span title="Not combined across leagues">{DASH}</span>
                ) : (
                  formatPpf(careerPpf)
                )}
              </TableCell>
              <TableCell className="px-3 py-3 text-center text-muted-foreground">{DASH}</TableCell>
              <TableCell className={num}>{statistics.firstPlaceFinishes}</TableCell>
              <TableCell className={cn(num, 'pr-4 md:pr-5')}>{statistics.topThreeFinishes}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      )}
    </section>
  );
}
