'use client';

import type { ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { parseLocalDate } from '@/lib/utils/date-utils';
import type { PlayerProfile } from '@/lib/types/player-statistics';
import { PlayerHeader } from './player-header';
import { HeadlineStrip } from './headline-strip';
import { OverviewTab } from './overview-tab';
import { SeasonsTab } from './seasons-tab';
import { EventsTab } from './events-tab';
import { careerPpf as getCareerPpf } from './profile-format';

export const PROFILE_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'seasons', label: 'Seasons' },
  { id: 'events', label: 'Events' },
] as const;

export type ProfileTab = (typeof PROFILE_TABS)[number]['id'];

/** URL state: `tab`, `league` (Events filter) and `season` (headline league when 2+ are current). */
export interface ProfileParams {
  tab: string | null;
  league: string | null;
  season: string | null;
}

interface PlayerProfileViewProps {
  profile: PlayerProfile;
  playerNumber: string;
  params: ProfileParams;
  onParamsChange: (changes: Partial<ProfileParams>) => void;
  claimControl?: ReactNode;
}

export function PlayerProfileView({
  profile,
  playerNumber,
  params,
  onParamsChange,
  claimControl,
}: PlayerProfileViewProps) {
  const { leagues, statistics, makeRateByDistance, ongoingEvents } = profile;
  const tab: ProfileTab = PROFILE_TABS.some((t) => t.id === params.tab) ? (params.tab as ProfileTab) : 'overview';
  // Service order ranks by completed events only; an ongoing event today must outrank an older completed one.
  const newestDate = (leagueId: string, latest: string | null) =>
    ongoingEvents.reduce((max, e) => (e.leagueId === leagueId && e.eventDate > max ? e.eventDate : max), latest ?? '');
  const currentLeagues = leagues
    .filter((league) => league.isCurrent)
    .map((league) => ({ league, date: newestDate(league.leagueId, league.latestEventDate) }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.league.leagueName.localeCompare(b.league.leagueName))
    .map(({ league }) => league);
  const league = currentLeagues.find((l) => l.leagueId === params.season) ?? currentLeagues[0] ?? null;
  const careerPpf = getCareerPpf(statistics.perFrameAverage, leagues);
  const eventHistory = [...profile.eventHistory].sort(
    (a, b) => parseLocalDate(b.eventDate).getTime() - parseLocalDate(a.eventDate).getTime()
  );

  return (
    <div className="flex flex-col">
      <PlayerHeader player={profile.player} leagues={leagues} ongoingEvents={ongoingEvents} claimControl={claimControl} />
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 px-4 pt-6 pb-14 md:px-6">
        <HeadlineStrip
          statistics={statistics}
          makeRateByDistance={makeRateByDistance}
          currentLeagues={currentLeagues}
          league={league}
          careerPpf={careerPpf}
          onLeagueChange={(season) => onParamsChange({ season })}
        />
        <Tabs value={tab} onValueChange={(value) => onParamsChange({ tab: value })} className="flex flex-col gap-5">
          <TabsList
            aria-label="Player sections"
            className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b bg-transparent p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {PROFILE_TABS.map((t) => (
              <TabsTrigger
                key={t.id}
                value={t.id}
                className="-mb-px flex-none rounded-none border-b-2 border-transparent px-4 pt-2.5 pb-3 text-sm text-muted-foreground data-[state=active]:border-success data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
              >
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="overview" className="mt-0">
            <OverviewTab
              playerNumber={playerNumber}
              statistics={statistics}
              careerPpf={careerPpf}
              league={league}
              makeRateByDistance={makeRateByDistance}
              eventHistory={eventHistory}
              ongoingEvents={ongoingEvents}
              onShowAllEvents={() => onParamsChange({ tab: 'events', league: null })}
            />
          </TabsContent>
          <TabsContent value="seasons" className="mt-0">
            <SeasonsTab statistics={statistics} leagues={leagues} careerPpf={careerPpf} />
          </TabsContent>
          <TabsContent value="events" className="mt-0">
            <EventsTab
              eventHistory={eventHistory}
              leagues={leagues}
              leagueFilter={params.league}
              onLeagueFilterChange={(leagueId) => onParamsChange({ league: leagueId })}
            />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
