'use client';

import type {
  PlayerEventHistory,
  PlayerLeagueStatistics,
  PlayerMakeRateByDistance,
  PlayerOngoingEvent,
  PlayerStatistics,
} from '@/lib/types/player-statistics';
import { EventList } from './event-history';
import { HandicapCard } from './handicap-card';
import { MakeRateCard } from './make-rate-card';
import { OngoingEvents } from './ongoing-events';
import { careerPpfText } from './headline-strip';
import { formatPercent, formatPpf, winFraction, DASH, type CareerPpf } from './profile-format';

const RECENT_EVENTS = 5;

interface OverviewTabProps {
  playerNumber: string;
  statistics: PlayerStatistics;
  careerPpf: CareerPpf;
  league: PlayerLeagueStatistics | null;
  makeRateByDistance: PlayerMakeRateByDistance[];
  eventHistory: PlayerEventHistory[];
  ongoingEvents: PlayerOngoingEvent[];
  onShowAllEvents: () => void;
}

export function OverviewTab({
  playerNumber,
  statistics,
  careerPpf,
  league,
  makeRateByDistance,
  eventHistory,
  ongoingEvents,
  onShowAllEvents,
}: OverviewTabProps) {
  const careerRecord = `${statistics.totalWins}–${statistics.totalLosses}`;
  const tiles = league
    ? [
        { label: 'Events played', value: String(league.eventsPlayed), sub: `Career ${statistics.eventsPlayed}` },
        {
          label: 'Win rate',
          value: `${league.totalWins}–${league.totalLosses}`,
          sub: `${formatPercent(winFraction(league.totalWins, league.totalLosses))} · Career ${careerRecord}`,
        },
        { label: 'Points per frame', value: formatPpf(league.perFrameAverage), sub: careerPpfText(careerPpf) },
        { label: 'Perfect matches', value: String(league.perfectMatches), sub: `Career ${statistics.perfectMatches}` },
        { label: '1st place finishes', value: String(league.firstPlaceFinishes), sub: `Career ${statistics.firstPlaceFinishes}` },
        { label: 'Top 3 finishes', value: String(league.topThreeFinishes), sub: `Career ${statistics.topThreeFinishes}` },
      ]
    : [
        { label: 'Events played', value: String(statistics.eventsPlayed) },
        {
          label: 'Win rate',
          value: careerRecord,
          sub: formatPercent(winFraction(statistics.totalWins, statistics.totalLosses)),
        },
        {
          label: 'Points per frame',
          value: careerPpf === 'mixed' ? DASH : formatPpf(careerPpf),
          sub: careerPpf === 'mixed' ? 'Not combined across leagues' : undefined,
        },
        { label: 'Perfect matches', value: String(statistics.perfectMatches), sub: 'All 3-putt frames' },
        { label: '1st place finishes', value: String(statistics.firstPlaceFinishes) },
        { label: 'Top 3 finishes', value: String(statistics.topThreeFinishes) },
      ];

  const inLeague = league ? eventHistory.filter((event) => event.leagueId === league.leagueId) : eventHistory;
  const recent = inLeague.slice(0, RECENT_EVENTS);
  const earlier = inLeague.length - recent.length;
  const elsewhere = eventHistory.length - inLeague.length;
  const footnote = [
    earlier > 0 && `+ ${earlier} earlier${league ? ' this season' : ''}`,
    elsewhere > 0 && `${elsewhere} in other leagues`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-5">
        <section aria-labelledby="tiles-heading" className="flex flex-col gap-2.5">
          <h2 id="tiles-heading" className="text-sm font-semibold text-muted-foreground">
            {league ? 'This season' : 'Career'}
          </h2>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {tiles.map((tile) => (
              <div key={tile.label} className="flex min-w-0 flex-col rounded-[14px] border bg-card px-4 py-3.5">
                <dt className="text-xs text-muted-foreground">{tile.label}</dt>
                <dd className="font-score text-[30px] leading-tight font-bold tabular-nums">{tile.value}</dd>
                {tile.sub && <dd className="text-xs text-muted-foreground">{tile.sub}</dd>}
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="recent-heading" className="overflow-hidden rounded-2xl border bg-card">
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3.5 md:px-5">
            <h2 id="recent-heading" className="text-[15px] font-semibold">Recent events</h2>
            {eventHistory.length > 0 && (
              <button
                type="button"
                onClick={onShowAllEvents}
                className="text-[13px] font-semibold text-success hover:underline"
              >
                All events
              </button>
            )}
          </div>
          {recent.length > 0 ? (
            <EventList events={recent} showLeague={!league} />
          ) : (
            <p className="px-4 py-3.5 text-sm text-muted-foreground md:px-5">
              {league ? 'No completed events this season yet.' : 'No events played yet.'}
            </p>
          )}
          {footnote && <p className="px-4 py-3 text-xs text-muted-foreground md:px-5">{footnote}</p>}
        </section>
      </div>

      <aside className="flex min-w-0 flex-col gap-5">
        <OngoingEvents ongoingEvents={ongoingEvents} />
        <HandicapCard playerNumber={playerNumber} />
        <MakeRateCard makeRateByDistance={makeRateByDistance} league={league} />
      </aside>
    </div>
  );
}
