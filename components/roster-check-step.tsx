'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatMoney } from '@/lib/utils/event-setup';
import { formatDistanceFt } from '@/components/zone-badge';
import { cn } from '@/lib/utils/utils';
import { KeptTeamsNotice } from '@/components/kept-teams-notice';
import type { EventWithDetails } from '@/lib/types/event';
import type { EventStartingZones, StartingZoneSuggestion } from '@/lib/types/handicap';
import { rosterCheck } from '@/lib/utils/roster-check';

function checksStartingZones(e: Pick<EventWithDetails, 'status' | 'handicap_enabled' | 'qualification_round_enabled' | 'qualification_distance_ft'>): boolean {
  return e.status === 'pre-bracket' && e.handicap_enabled && e.qualification_round_enabled && e.qualification_distance_ft != null;
}

function unconfirmedSummary(players: StartingZoneSuggestion[], zones: EventStartingZones['zones']): string {
  const dist = (zone: number) => zones.find((z) => z.zone === zone)?.distance_ft;
  if (players.length === 1) {
    const [player] = players;
    const ft = dist(player.current_zone);
    return `${player.player_name} will play from Zone ${player.current_zone}${ft != null ? ` (${formatDistanceFt(ft)} ft)` : ''}.`;
  }
  const list = players.map((p) => {
    const ft = dist(p.current_zone);
    return `${p.player_name} (Zone ${p.current_zone}${ft != null ? `, ${formatDistanceFt(ft)} ft` : ''})`;
  });
  return `Will play from their current zone: ${list.join(', ')}.`;
}

type CheckState = 'ok' | 'warn';

function CheckRow({ state, title, children }: { state: CheckState; title: string; children?: React.ReactNode }) {
  return (
    <li className={cn('flex items-start gap-3 border-b px-3.5 py-3 last:border-b-0', state === 'warn' && 'bg-warning/10')}>
      <span
        className={cn(
          'mt-px inline-flex size-[22px] flex-none items-center justify-center rounded-full text-[13px] font-bold text-white',
          state === 'ok' ? 'bg-success' : 'bg-warning'
        )}
        aria-label={state === 'ok' ? 'OK' : 'Check'}
      >
        {state === 'ok' ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : '!'}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-[15px] font-semibold">{title}</span>
        {children}
      </div>
    </li>
  );
}

/**
 * Last call before teams are drawn: the roster count against payments (the cash box and
 * payment app) and zones. The page's copy of the roster misses payments marked on other
 * devices, so the counts are fetched here and on every return to the window.
 */
export function RosterCheckStep({
  event: pageEvent,
  onContinue,
  onCancel,
}: {
  event: EventWithDetails;
  onContinue: () => void;
  onCancel: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [event, setEvent] = useState(pageEvent);
  const [startingZones, setStartingZones] = useState<EventStartingZones | null>(null);
  const [startingZonesStatus, setStartingZonesStatus] = useState<'idle' | 'loading' | 'loaded' | 'failed'>('idle');
  const [freshness, setFreshness] = useState<'loading' | 'current' | 'failed' | 'signed-out'>('loading');
  const latestRequest = useRef(0);
  const eventId = pageEvent.id;
  const prefetchStartingZones = checksStartingZones(pageEvent);

  const refresh = useCallback(async () => {
    const request = ++latestRequest.current;
    setFreshness('loading');
    const zonesFetch = prefetchStartingZones
      ? fetch(`/api/event/${eventId}/starting-zones`, { cache: 'no-store' }).catch(() => null)
      : null;
    try {
      const response = await fetch(`/api/event/${eventId}`, { cache: 'no-store' });
      if (request !== latestRequest.current) return;
      if (response.status === 401 || response.status === 403) {
        setFreshness('signed-out');
        return;
      }
      if (!response.ok) throw new Error('Failed to load the roster');
      const loaded: EventWithDetails = await response.json();
      if (request !== latestRequest.current) return;
      // A public viewer gets the roster too, but without payments: everyone would look unpaid.
      if (loaded.viewer_is_admin !== true) {
        setFreshness('signed-out');
        return;
      }
      setEvent(loaded);
      setFreshness('current');

      if (!checksStartingZones(loaded)) {
        setStartingZones(null);
        setStartingZonesStatus('idle');
        return;
      }
      // Fill in starting zones separately so a slow request never blocks Preview teams.
      setStartingZonesStatus('loading');
      void (async () => {
        try {
          const res = await (zonesFetch ?? fetch(`/api/event/${eventId}/starting-zones`, { cache: 'no-store' }));
          if (request !== latestRequest.current) return;
          if (!res || !res.ok) {
            setStartingZones(null);
            setStartingZonesStatus('failed');
            return;
          }
          const data: EventStartingZones = await res.json();
          if (request !== latestRequest.current) return;
          setStartingZones(data);
          setStartingZonesStatus('loaded');
        } catch {
          if (request === latestRequest.current) {
            setStartingZones(null);
            setStartingZonesStatus('failed');
          }
        }
      })();
    } catch {
      if (request === latestRequest.current) setFreshness('failed');
    }
  }, [eventId, prefetchStartingZones]);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    // Phones returning from another app may not fire focus.
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      latestRequest.current += 1;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refresh]);

  const { substitutedOut, playerCount, teamCount, shortfall, unpaid, split, missingZone, zones } = rosterCheck(event);
  const unconfirmedStartingZones = startingZones?.players.filter((player) => !player.confirmed) ?? [];

  const countTitle = [
    `${playerCount} player${playerCount === 1 ? '' : 's'}`,
    event.team_size > 1 && !shortfall ? `${teamCount} teams` : null,
    unpaid === 0 ? 'everyone marked paid' : `${unpaid} not marked paid`,
  ].filter(Boolean).join(' · ');

  return (
    <>
      <DialogHeader className="gap-1.5 px-5 pt-[22px] pb-4 pr-14 text-left sm:px-7">
        <DialogTitle className="text-[22px] font-bold">Close registration and start the bracket?</DialogTitle>
        <DialogDescription>
          Teams are drawn from the players below. Adding someone later means substituting them in, filling a bye or
          reopening registration.
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 overflow-auto px-5 pb-4 sm:px-7">
        {freshness === 'signed-out' ? (
          <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-sm">
            <span className="min-w-0 flex-1 basis-60">
              You’re no longer signed in as an admin of this league. Sign in again to see current payments.
            </span>
            <Button asChild variant="outline" size="sm">
              <Link href={`/auth/login?next=${encodeURIComponent(`/admin/event/${eventId}`)}`}>Sign in</Link>
            </Button>
          </div>
        ) : freshness === 'failed' ? (
          <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-sm">
            <span>Couldn’t load the current roster. The counts below may be out of date.</span>
            <Button variant="outline" size="sm" onClick={() => void refresh()}>Try again</Button>
          </div>
        ) : (
          <p role="status" className="mb-2 text-[13px] text-muted-foreground">
            {freshness === 'loading' ? 'Updating counts…' : 'Counts are up to date.'}
          </p>
        )}
        <div aria-busy={freshness === 'loading'} className={cn(freshness !== 'current' && 'opacity-50')}>
          <KeptTeamsNotice event={event} className="mb-3" />
          <ul className="m-0 flex list-none flex-col overflow-hidden rounded-xl border p-0">
            <CheckRow state={unpaid === 0 && !shortfall ? 'ok' : 'warn'} title={countTitle}>
              <span className="text-[13px] text-muted-foreground">
                {split.cash} cash{split.cashTotal != null && ` (${formatMoney(split.cashTotal)})`} · {split.electronic} electronic
                {split.waived > 0 && ` · ${split.waived} waived`}.
                {' '}Does that match the cash box and payment app?
              </span>
              {substitutedOut.length > 0 && (
                <span className="wrap-anywhere text-[13px] text-muted-foreground">
                  {substitutedOut.length} substituted out (payments included):{' '}
                  {substitutedOut.map((p) => `${p.player.full_name}${p.payment_type == null ? ' (not marked paid)' : ''}`).join(', ')}.
                </span>
              )}
              {shortfall && <span className="text-[13px] font-medium text-warning">{shortfall}.</span>}
            </CheckRow>

            {event.handicap_enabled && (
              <CheckRow
                state={missingZone.length === 0 ? 'ok' : 'warn'}
                title={missingZone.length === 0 ? 'Every player has a zone' : `${missingZone.length} without a zone`}
              >
                <span className="text-[13px] text-muted-foreground">
                  {missingZone.length > 0
                    ? missingZone.map((p) => p.player.full_name).join(', ')
                    : zones.map(({ zone, count }) => `Zone ${zone} · ${count}`).join('  ·  ')}
                </span>
              </CheckRow>
            )}

            {startingZonesStatus === 'loading' ? (
              <li className="flex items-center gap-3 border-b px-3.5 py-3 text-[13px] text-muted-foreground last:border-b-0">
                <Loader2 className="size-4 flex-none animate-spin" aria-hidden="true" />
                <span>Checking starting zones…</span>
              </li>
            ) : startingZonesStatus === 'failed' ? (
              <CheckRow state="warn" title="Couldn’t check starting zones">
                <span className="text-[13px] text-muted-foreground">
                  Players with unconfirmed starting zones will play from their current zone.
                </span>
              </CheckRow>
            ) : startingZonesStatus === 'loaded' && unconfirmedStartingZones.length > 0 ? (
              <CheckRow
                state="warn"
                title={`${unconfirmedStartingZones.length} starting ${unconfirmedStartingZones.length === 1 ? 'zone' : 'zones'} not confirmed`}
              >
                <span className="wrap-anywhere text-[13px] text-muted-foreground">
                  {unconfirmedSummary(unconfirmedStartingZones, startingZones?.zones ?? [])}
                </span>
              </CheckRow>
            ) : startingZonesStatus === 'loaded' && startingZones && startingZones.players.length > 0 ? (
              <CheckRow state="ok" title="Starting zones confirmed">
                <span className="text-[13px] text-muted-foreground">Every new player has a confirmed starting zone.</span>
              </CheckRow>
            ) : null}
          </ul>
        </div>

        <label className="mt-[18px] flex cursor-pointer items-start gap-2.5 text-sm leading-[1.45]">
          <input
            type="checkbox"
            className="mt-px size-5 flex-none accent-primary"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          <span>
            I called last call for registration and everyone has confirmed their name
            {event.handicap_enabled ? ' and zone' : ''}.
          </span>
        </label>
      </div>

      <DialogFooter className="flex-wrap gap-2.5 border-t px-5 py-[18px] sm:px-7">
        <Button variant="outline" onClick={onCancel} className="w-full sm:w-auto">
          Keep registration open
        </Button>
        <Button onClick={onContinue} disabled={!confirmed || freshness !== 'current' || shortfall !== null} className="w-full sm:w-auto">
          Preview teams
        </Button>
      </DialogFooter>
    </>
  );
}
