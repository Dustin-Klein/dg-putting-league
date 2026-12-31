'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils/utils';
import { PlayerNames } from '@/components/player-link';
import { PoolBadge } from '@/components/pool-badge';
import { formatPlacement } from '@/lib/utils/format-utils';
import { formatShortDate } from '@/lib/utils/date-utils';
import type { PlayerEventHistory } from '@/lib/types/player-statistics';

interface EventListProps {
  events: PlayerEventHistory[];
  showLeague?: boolean;
}

/** Newest-first rows of completed events; callers sort and filter. */
export function EventList({ events, showLeague = true }: EventListProps) {
  return (
    <ul className="flex flex-col">
      {events.map((event) => (
        <li key={event.eventId} className="flex items-center gap-3.5 border-b px-4 py-3 md:px-5">
          <span
            className={cn(
              'inline-flex h-8 w-11 shrink-0 items-center justify-center rounded-lg font-score text-lg font-bold',
              event.placement === 1 ? 'bg-gold/15 text-gold' : 'bg-muted text-foreground'
            )}
          >
            {event.placement !== null ? formatPlacement(event.placement) : '–'}
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium">
              <Link href={`/event/${event.eventId}/bracket`} className="hover:underline">
                <time dateTime={event.eventDate}>{formatShortDate(event.eventDate)}</time>
              </Link>
              {showLeague && <span className="font-normal text-muted-foreground"> · {event.leagueName}</span>}
            </span>
            {(event.pool || event.teammateName || event.eventLocation) && (
              <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                <PoolBadge pool={event.pool} />
                {event.teammateName && (
                  <span>with {event.teammates?.length ? <PlayerNames players={event.teammates} /> : event.teammateName}</span>
                )}
                {event.eventLocation && (
                  <span>
                    {event.teammateName && '· '}
                    {event.eventLocation}
                  </span>
                )}
              </span>
            )}
          </div>
          <span className="shrink-0 font-score text-xl font-semibold tabular-nums">
            {event.wins > 0 || event.losses > 0 ? `${event.wins}–${event.losses}` : '–'}
          </span>
        </li>
      ))}
    </ul>
  );
}
