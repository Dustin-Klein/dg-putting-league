'use client';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatDistanceFt } from '@/components/zone-badge';
import { cn } from '@/lib/utils/utils';
import type {
  PlayerLeagueStatistics,
  PlayerMakeRateByDistance,
  PlayerStatistics,
} from '@/lib/types/player-statistics';
import {
  DASH,
  formatPercent,
  formatPpf,
  mainDistance,
  makeFraction,
  winFraction,
  type CareerPpf,
} from './profile-format';

interface HeadlineStripProps {
  statistics: PlayerStatistics;
  makeRateByDistance: PlayerMakeRateByDistance[];
  currentLeagues: PlayerLeagueStatistics[];
  league: PlayerLeagueStatistics | null;
  careerPpf: CareerPpf;
  onLeagueChange: (leagueId: string) => void;
}

interface Figure {
  label: string;
  value: string;
  career?: string;
}

/** Headline figures for the current league with career underneath; career only when no league is current. */
export function HeadlineStrip({
  statistics,
  makeRateByDistance,
  currentLeagues,
  league,
  careerPpf,
  onLeagueChange,
}: HeadlineStripProps) {
  const careerWin = formatPercent(winFraction(statistics.totalWins, statistics.totalLosses));
  let figures: Figure[];

  if (league) {
    const distance = mainDistance(league.makeRateByDistance);
    const careerAtDistance = distance
      ? makeRateByDistance.find((row) => row.distanceFt === distance.distanceFt)
      : undefined;
    figures = [
      { label: 'Win %', value: formatPercent(winFraction(league.totalWins, league.totalLosses)), career: `Career ${careerWin}` },
      { label: 'Points per frame', value: formatPpf(league.perFrameAverage), career: careerPpfText(careerPpf) },
      { label: 'Events', value: String(league.eventsPlayed), career: `Career ${statistics.eventsPlayed}` },
      distance
        ? {
            label: `${formatDistanceFt(distance.distanceFt)} ft make`,
            value: formatPercent(makeFraction(distance)),
            career: `Career ${formatPercent(makeFraction(careerAtDistance))}`,
          }
        : { label: 'Make %', value: DASH, career: 'Under 30 putts' },
    ];
  } else {
    const distance = mainDistance(makeRateByDistance);
    figures = [
      { label: 'Win %', value: careerWin },
      { label: 'Points per frame', value: careerPpf === 'mixed' ? DASH : formatPpf(careerPpf), career: careerPpf === 'mixed' ? 'Not combined across leagues' : undefined },
      { label: 'Events', value: String(statistics.eventsPlayed) },
      distance
        ? { label: `${formatDistanceFt(distance.distanceFt)} ft make`, value: formatPercent(makeFraction(distance)) }
        : { label: 'Make %', value: DASH },
    ];
  }

  return (
    <section aria-labelledby="headline-heading" className="rounded-2xl border bg-card px-5 pt-4 pb-1 md:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="headline-heading" className="text-[13px] font-semibold text-muted-foreground">
          {league ? <>This season · {league.leagueName}</> : 'Career'}
        </h2>
        {currentLeagues.length > 1 && league && (
          <Select value={league.leagueId} onValueChange={onLeagueChange}>
            <SelectTrigger className="h-9 w-[220px] max-w-full" aria-label="Current league">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {currentLeagues.map((option) => (
                <SelectItem key={option.leagueId} value={option.leagueId}>
                  {option.leagueName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <dl className="grid grid-cols-2 md:grid-cols-4">
        {figures.map((figure, index) => (
          <div
            key={figure.label}
            className={cn(
              'flex min-w-0 flex-col py-3 md:pt-2.5 md:pb-4',
              index > 0 && 'md:border-l md:pl-5'
            )}
          >
            <dt className="text-xs text-muted-foreground">{figure.label}</dt>
            <dd className="font-score text-[34px] leading-tight font-bold tabular-nums">{figure.value}</dd>
            {figure.career && <dd className="text-xs text-muted-foreground">{figure.career}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}

export function careerPpfText(careerPpf: CareerPpf): string {
  return careerPpf === 'mixed' ? 'Career: not combined' : `Career ${formatPpf(careerPpf)}`;
}
