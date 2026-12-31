'use client';

import Link from 'next/link';
import { CalendarDays, MapPin, Users } from 'lucide-react';
import { PlayerNames } from '@/components/player-link';
import { PoolBadge } from '@/components/pool-badge';
import { EventStatusBadge } from '@/components/status-badge';
import { formatDisplayDate } from '@/lib/utils/date-utils';
import type { PlayerOngoingEvent } from '@/lib/types/player-statistics';

interface OngoingEventsProps {
  ongoingEvents: PlayerOngoingEvent[];
}

function getStatusLabel(status: PlayerOngoingEvent['eventStatus']): string {
  switch (status) {
    case 'created':
      return 'Upcoming';
    case 'pre-bracket':
      return 'Registration';
    case 'bracket':
      return 'In Progress';
    default:
      return status.charAt(0).toUpperCase() + status.slice(1);
  }
}

export function OngoingEvents({ ongoingEvents }: OngoingEventsProps) {
  if (ongoingEvents.length === 0) return null;

  return (
    <>
      {ongoingEvents.map((event) => {
        const live = event.eventStatus === 'bracket';
        return (
          <section
            key={event.eventId}
            aria-label={`${live ? 'Playing now' : 'Ongoing event'}: ${event.leagueName}`}
            className="flex flex-col rounded-2xl border bg-card p-5"
          >
            {live ? (
              <span className="flex items-center gap-2 text-xs font-semibold tracking-wider text-success uppercase">
                <span aria-hidden="true" className="size-2 rounded-full bg-success" />
                Playing now
              </span>
            ) : (
              <EventStatusBadge status={event.eventStatus} label={getStatusLabel(event.eventStatus)} className="w-fit" />
            )}
            <h2 className="mt-2 text-[15px] font-semibold">{event.leagueName}</h2>
            <div className="mt-2.5 flex flex-col gap-2 text-[13px] text-muted-foreground">
              <span className="flex items-center gap-2">
                <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
                <span>
                  <time dateTime={event.eventDate}>{formatDisplayDate(event.eventDate)}</time> · {getStatusLabel(event.eventStatus)}
                </span>
              </span>
              {event.eventLocation && (
                <span className="flex items-center gap-2">
                  <MapPin className="size-4 shrink-0" aria-hidden="true" />
                  {event.eventLocation}
                </span>
              )}
              {(event.pool || event.teammateName) && (
                <span className="flex flex-wrap items-center gap-2">
                  <Users className="size-4 shrink-0" aria-hidden="true" />
                  {event.pool && (
                    <span className="inline-flex items-center gap-1.5">
                      Pool <PoolBadge pool={event.pool} />
                    </span>
                  )}
                  {event.teammateName && (
                    <span>with {event.teammates?.length ? <PlayerNames players={event.teammates} /> : event.teammateName}</span>
                  )}
                </span>
              )}
            </div>
            <Link
              href={`/event/${event.eventId}/bracket`}
              className="mt-3.5 rounded-lg border bg-control px-3 py-2 text-center text-[13px] font-semibold hover:bg-muted"
            >
              {live ? 'View live event' : 'View event'}
            </Link>
          </section>
        );
      })}
    </>
  );
}
