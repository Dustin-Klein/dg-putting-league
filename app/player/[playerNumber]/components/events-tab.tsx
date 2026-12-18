'use client';

import { cn } from '@/lib/utils/utils';
import type { PlayerEventHistory, PlayerLeagueStatistics } from '@/lib/types/player-statistics';
import { EventList } from './event-history';

interface EventsTabProps {
  eventHistory: PlayerEventHistory[];
  leagues: PlayerLeagueStatistics[];
  leagueFilter: string | null;
  onLeagueFilterChange: (leagueId: string | null) => void;
}

export function EventsTab({ eventHistory, leagues, leagueFilter, onLeagueFilterChange }: EventsTabProps) {
  const withEvents = new Set(eventHistory.map((event) => event.leagueId));
  const chips = leagues.filter((league) => withEvents.has(league.leagueId));
  const active = chips.some((league) => league.leagueId === leagueFilter) ? leagueFilter : null;
  const events = active ? eventHistory.filter((event) => event.leagueId === active) : eventHistory;

  return (
    <div className="flex flex-col gap-3.5">
      {chips.length > 1 && (
        <div role="group" aria-label="Filter by league" className="flex flex-wrap gap-2">
          <FilterChip pressed={active === null} onClick={() => onLeagueFilterChange(null)}>
            All
          </FilterChip>
          {chips.map((league) => (
            <FilterChip
              key={league.leagueId}
              pressed={active === league.leagueId}
              onClick={() => onLeagueFilterChange(league.leagueId)}
            >
              {league.leagueName}
            </FilterChip>
          ))}
        </div>
      )}
      <section aria-labelledby="events-heading" className="overflow-hidden rounded-2xl border bg-card">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b px-4 py-3.5 md:px-5">
          <h2 id="events-heading" className="text-[15px] font-semibold">Event history</h2>
          <span className="text-xs text-muted-foreground">
            {events.length} {events.length === 1 ? 'event' : 'events'}
          </span>
        </div>
        {events.length > 0 ? (
          <EventList events={events} showLeague={active === null} />
        ) : (
          <p className="px-4 py-3.5 text-sm text-muted-foreground md:px-5">No events played yet.</p>
        )}
      </section>
    </div>
  );
}

function FilterChip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'max-w-full truncate rounded-full border px-3 py-1.5 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
        pressed ? 'border-foreground bg-foreground text-background' : 'bg-card text-foreground hover:bg-muted'
      )}
    >
      {children}
    </button>
  );
}
