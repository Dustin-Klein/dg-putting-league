'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Loader2, Pencil, Trash2 } from 'lucide-react';
import type { SiteEventRow, SiteLeagueRow } from '@/lib/types/site-admin';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { EventStatusBadge } from '@/components/status-badge';
import { SecondChanceMark } from '@/components/league/second-chance-mark';
import { formatDateParts } from '@/lib/utils/date-utils';
import { cn } from '@/lib/utils/utils';
import { SELECT_CLASS, errorMessage, siteAdminFetch } from './site-admin-api';
import { plural, useAccessRecheck } from './oversight-shared';
import { DeleteEventDialog, EDITABLE_STATUSES, EditEventDialog } from './event-dialogs';

interface Filters {
  status: SiteEventRow['status'] | '';
  leagueId: string;
  from: string;
  to: string;
}

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; events: SiteEventRow[]; query: string; refreshError?: string }
  | { kind: 'error'; message: string }
  | { kind: 'leaving' };

type Pending = { action: 'edit' | 'delete'; eventId: string };

const STATUS_OPTIONS: { value: SiteEventRow['status']; label: string }[] = [
  { value: 'created', label: 'Created' },
  { value: 'pre-bracket', label: 'Pre-Bracket' },
  { value: 'bracket', label: 'Bracket' },
  { value: 'completed', label: 'Completed' },
];

function queryOf(filters: Filters) {
  const params = new URLSearchParams();
  for (const key of ['status', 'leagueId', 'from', 'to'] as const) {
    if (filters[key]) params.set(key, filters[key]);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

export function SiteEvents({ initialLeagueId = '' }: { initialLeagueId?: string }) {
  const recheck = useAccessRecheck();
  const [filters, setFilters] = useState<Filters>({ status: '', leagueId: initialLeagueId, from: '', to: '' });
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [leagues, setLeagues] = useState<Pick<SiteLeagueRow, 'id' | 'name'>[] | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const generation = useRef(0);
  // The query whose rows are on screen, if any.
  const shownQuery = useRef<string | null>(null);
  const { toast } = useToast();
  const rangeError = filters.from && filters.to && filters.from > filters.to ? 'The start date is after the end date.' : null;

  const leave = useCallback(() => {
    generation.current += 1;
    setState({ kind: 'leaving' });
    setPending(null);
  }, []);

  const load = useCallback(
    async (current: Filters) => {
      const run = ++generation.current;
      const query = queryOf(current);
      try {
        const { events } = await siteAdminFetch<{ events: SiteEventRow[] }>(`/api/site-admin/events${query}`);
        if (run !== generation.current) return;
        shownQuery.current = query;
        setState({ kind: 'ready', events, query });
      } catch (error) {
        if (run !== generation.current) return;
        if (await recheck(error)) {
          leave();
          return;
        }
        if (run !== generation.current) return;
        const message = errorMessage(error);
        // Earlier rows stay up only as a stale copy of the same query; other filters get a retryable error.
        if (shownQuery.current === query) {
          setState((prev) => (prev.kind === 'ready' ? { ...prev, refreshError: message } : { kind: 'error', message }));
          // The banner sits above the list; the toast reaches someone working further down.
          toast({ title: "Couldn't refresh events", description: message, variant: 'destructive' });
        } else {
          shownQuery.current = null;
          setState({ kind: 'error', message });
        }
      }
    },
    [recheck, leave, toast]
  );

  useEffect(() => {
    if (rangeError) {
      // Drops any response for the previous filters.
      generation.current += 1;
      return;
    }
    void load(filters);
  }, [filters, rangeError, load]);

  useEffect(() => {
    let cancelled = false;
    siteAdminFetch<{ leagues: SiteLeagueRow[] }>('/api/site-admin/leagues').then(
      ({ leagues: rows }) => {
        if (!cancelled) setLeagues(rows.map(({ id, name }) => ({ id, name })));
      },
      // The league filter is a convenience; the event list reports access problems itself.
      () => undefined
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const reload = () => load(filters);
  const update = (patch: Partial<Filters>) => setFilters((prev) => ({ ...prev, ...patch }));
  const filtered = Boolean(filters.status || filters.leagueId || filters.from || filters.to);

  if (state.kind === 'leaving') return null;

  // Keep a deep-linked league selectable before the league list arrives.
  const leagueOptions =
    leagues ??
    (state.kind === 'ready'
      ? [...new Map(state.events.map((event) => [event.leagueId, { id: event.leagueId, name: event.leagueName }])).values()]
      : []);
  if (filters.leagueId && !leagueOptions.some((league) => league.id === filters.leagueId)) {
    leagueOptions.push({ id: filters.leagueId, name: 'Selected league' });
  }

  // Rows are shown and actionable only for the filters they were fetched for.
  const current = state.kind === 'ready' && !rangeError && state.query === queryOf(filters);
  const events = current ? state.events : [];
  const target = pending ? events.find((event) => event.id === pending.eventId) : undefined;
  const close = () => setPending(null);

  return (
    <section aria-labelledby="site-events-heading" className="flex flex-col gap-3">
      <h2 id="site-events-heading" className="sr-only">
        All events
      </h2>
      <fieldset className="grid grid-cols-2 gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto_auto] sm:items-end">
        <legend className="sr-only">Filter events</legend>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="site-event-status">Status</Label>
          <select
            id="site-event-status"
            value={filters.status}
            onChange={(e) => update({ status: e.target.value as Filters['status'] })}
            className={SELECT_CLASS}
          >
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="site-event-league">League</Label>
          <select
            id="site-event-league"
            value={filters.leagueId}
            onChange={(e) => update({ leagueId: e.target.value })}
            className={SELECT_CLASS}
          >
            <option value="">All leagues</option>
            {leagueOptions.map((league) => (
              <option key={league.id} value={league.id}>
                {league.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="site-event-from">From</Label>
          <Input
            id="site-event-from"
            type="date"
            value={filters.from}
            onChange={(e) => update({ from: e.target.value })}
            aria-invalid={rangeError ? true : undefined}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="site-event-to">To</Label>
          <Input
            id="site-event-to"
            type="date"
            value={filters.to}
            onChange={(e) => update({ to: e.target.value })}
            aria-invalid={rangeError ? true : undefined}
          />
        </div>
        {(rangeError || filtered) && (
          <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 sm:col-span-4">
            {rangeError ? (
              <p role="alert" className="text-sm text-destructive">
                {rangeError}
              </p>
            ) : (
              <span />
            )}
            {filtered && (
              <Button variant="ghost" size="sm" onClick={() => setFilters({ status: '', leagueId: '', from: '', to: '' })}>
                Clear filters
              </Button>
            )}
          </div>
        )}
      </fieldset>

      {(state.kind === 'loading' || (state.kind === 'ready' && !current && !rangeError)) && (
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading events…
        </div>
      )}

      {state.kind === 'error' && (
        <div className="flex max-w-xl flex-col gap-3 rounded-2xl border bg-card p-5">
          <p role="alert" className="text-sm text-destructive">
            {state.message}
          </p>
          <Button variant="outline" className="self-start" onClick={reload}>
            Try again
          </Button>
        </div>
      )}

      {current && state.kind === 'ready' && (
        <>
          {state.refreshError && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2">
              <p role="alert" className="text-sm text-destructive">
                Couldn&apos;t refresh: {state.refreshError}
              </p>
              <Button variant="outline" size="sm" onClick={reload}>
                Refresh
              </Button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-sm text-muted-foreground">
              {plural(events.length, 'event')}
              {filtered ? ' match these filters' : ' on the site'}
            </p>
          </div>
          {events.length === 0 ? (
            <div className="rounded-xl border-[1.5px] border-dashed border-input px-[18px] py-4 text-[15px] font-bold">
              {filtered ? 'No events match these filters' : 'No events on the site yet'}
            </div>
          ) : (
            <ol aria-label="Events" className="m-0 flex list-none flex-col gap-3 p-0">
              {events.map((event) => (
                <EventRow
                  key={event.id}
                  event={event}
                          onAction={(action) => setPending({ action, eventId: event.id })}
                />
              ))}
            </ol>
          )}
        </>
      )}

      {target && pending?.action === 'edit' && (
        <EditEventDialog
          key={`edit-${target.id}`}
          event={target}
          onClose={close}
          onDone={reload}
          onReload={reload}
          onAccessLost={leave}
        />
      )}
      {target && pending?.action === 'delete' && (
        <DeleteEventDialog
          key={`delete-${target.id}`}
          event={target}
          onClose={close}
          onDone={reload}
          onReload={reload}
          onAccessLost={leave}
        />
      )}
    </section>
  );
}

function EventRow({ event, onAction }: { event: SiteEventRow; onAction: (action: Pending['action']) => void }) {
  const { month, day, year } = formatDateParts(event.eventDate);
  const editable = EDITABLE_STATUSES.includes(event.status);
  const live = event.status === 'bracket';
  const label = `${event.leagueName} on ${event.eventDate}`;

  return (
    <li className={cn('overflow-hidden rounded-[14px] border bg-card', live && 'border-[1.5px] border-success')}>
      <div className="flex gap-4 px-4 pt-4 pb-3 sm:px-[22px]">
        <div className="flex w-12 shrink-0 flex-col items-center leading-none" aria-hidden="true">
          <span className="text-xs font-bold tracking-[0.08em] text-muted-foreground">{month}</span>
          <span className="font-score text-[32px] font-bold tabular-nums">{day}</span>
          <span className="text-[11px] text-muted-foreground tabular-nums">{year}</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-1">
            <span className="sr-only">{event.eventDate}</span>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
              <span className="text-lg font-bold break-words">{event.leagueName}</span>
              <EventStatusBadge status={event.status} />
            </div>
            {event.linkType === 'second_chance' && <SecondChanceMark className="text-sm" iconClassName="size-[14px]" />}
            <span className="text-sm text-muted-foreground">
              {[
                event.location,
                plural(event.playerCount, 'player'),
                event.matchCount > 0 && `${event.completedMatchCount}/${event.matchCount} matches`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <Button variant="outline" asChild>
            <Link href={`/admin/event/${event.id}`} prefetch={false} aria-label={`Open event ${label}`}>
              Open
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1 border-t border-muted px-2 py-1.5 sm:px-3.5">
        {editable ? (
          <Button variant="ghost" size="sm" onClick={() => onAction('edit')} aria-label={`Edit event ${label}`}>
            <Pencil aria-hidden="true" />
            Edit
          </Button>
        ) : (
          <span className="px-2.5 text-xs text-muted-foreground">Date and location are locked once the bracket starts.</span>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => onAction('delete')}
          aria-label={`Delete event ${label}`}
        >
          <Trash2 aria-hidden="true" />
          Delete
        </Button>
      </div>
    </li>
  );
}
