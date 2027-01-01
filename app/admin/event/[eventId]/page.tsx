'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { EventHeader, PlayerManagement, BracketSection, TeamDisplay, ResultsDisplay, PayoutsDisplay } from './components';
import { EventWithDetails } from '@/lib/types/event';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EntryZoneCell, EventHandicapProvider, EventHandicapSummary } from './components/event-handicap';
import { EventBracketProvider } from './components/event-bracket-context';
import { SecondChancePanel, SecondChanceRosterPanel } from './components/second-chance';
import { EventStatsTab } from './components/event-stats-tab';
import { StartingZonesCard } from './components/starting-zones';

function EventContent({
  event,
  isAdmin,
  qualificationSaves,
  paymentSaves,
  distanceSaves,
  onPlayersUpdate,
  onQualificationSaved,
  onPaymentSaved,
  onZonesConfirmed,
  onRefresh,
}: {
  event: EventWithDetails;
  isAdmin: boolean;
  qualificationSaves: number;
  paymentSaves: number;
  distanceSaves: number;
  onPlayersUpdate: (players: EventWithDetails['players']) => void;
  onQualificationSaved: () => void;
  onPaymentSaved: () => void;
  onZonesConfirmed: () => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const hasEntryFee = event.entry_fee_per_player != null;

  if (event.status === 'completed') {
    const entries = new Map(event.players.map((entry) => [entry.id, entry]));
    const results = (
      <div className="space-y-8">
        <ResultsDisplay
          eventId={event.id}
          aside={hasEntryFee ? (
            <PayoutsDisplay eventId={event.id} eventStatus={event.status} isAdmin={isAdmin} />
          ) : null}
          memberAccessory={event.handicap_enabled ? (eventPlayerId) => {
            const entry = entries.get(eventPlayerId);
            return entry ? <EntryZoneCell entry={entry} compact /> : null;
          } : undefined}
        />
        <EventHandicapSummary />
      </div>
    );
    if (!isAdmin) return results;
    return (
      <Tabs defaultValue="results" className="w-full">
        <div className="flex justify-center mb-6">
          <TabsList>
            <TabsTrigger value="results">Results</TabsTrigger>
            <TabsTrigger value="stats">Stats</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="results">{results}</TabsContent>
        <TabsContent value="stats"><EventStatsTab eventId={event.id} /></TabsContent>
      </Tabs>
    );
  }

  if (event.status === 'bracket') {
    return (
      <Tabs defaultValue="bracket" className="w-full">
        <div className="flex justify-center mb-6">
          <TabsList>
            <TabsTrigger value="bracket">Bracket</TabsTrigger>
            <TabsTrigger value="teams">Teams ({event.teams?.length || 0})</TabsTrigger>
            {isAdmin && <TabsTrigger value="stats">Stats</TabsTrigger>}
          </TabsList>
        </div>

        <TabsContent value="bracket" className="space-y-4">
          <BracketSection
            eventId={event.id}
            isAdmin={isAdmin}
            doubleGrandFinal={event.double_grand_final}
            event={event}
            onEventChanged={onRefresh}
          />
        </TabsContent>

        <TabsContent value="teams">
          <TeamDisplay event={event} isAdmin={isAdmin} onChanged={onRefresh} />
        </TabsContent>

        {isAdmin && (
          <TabsContent value="stats">
            <EventStatsTab eventId={event.id} />
          </TabsContent>
        )}
      </Tabs>
    );
  }

  return (
    <div className="space-y-6">
      {isAdmin && event.status === 'pre-bracket' && (
        <StartingZonesCard
          event={event}
          qualificationSaves={qualificationSaves}
          paymentSaves={paymentSaves}
          distanceSaves={distanceSaves}
          onZonesConfirmed={onZonesConfirmed}
        />
      )}
      <PlayerManagement
        event={event}
        isAdmin={isAdmin}
        onPlayersUpdate={onPlayersUpdate}
        onQualificationSaved={onQualificationSaved}
        onPaymentSaved={onPaymentSaved}
        onRefresh={onRefresh}
      />
    </div>
  );
}

class EventAccessLostError extends Error {}

function mergeZoneFields(
  target: EventWithDetails['players'],
  source: EventWithDetails['players']
): EventWithDetails['players'] {
  const byId = new Map(source.map((player) => [player.id, player]));
  return target.map((player) => {
    const updated = byId.get(player.id);
    return updated
      ? {
          ...player,
          zone: updated.zone,
          putt_distance_ft: updated.putt_distance_ft,
          distance_override: updated.distance_override,
        }
      : player;
  });
}

async function fetchEvent(eventId: string): Promise<EventWithDetails> {
  const response = await fetch(`/api/event/${eventId}`, {
    // The proxy redirects signed-out requests to the sign-in page; never parse that as the event.
    redirect: 'manual',
  });
  const contentType = response.headers.get('content-type');
  if (
    response.type === 'opaqueredirect' ||
    response.redirected ||
    (response.status >= 300 && response.status < 400) ||
    [401, 403, 404].includes(response.status) ||
    (response.ok && contentType !== null && !contentType.includes('application/json'))
  ) {
    throw new EventAccessLostError(`Event no longer accessible (${response.status})`);
  }
  if (!response.ok) {
    throw new Error('Failed to fetch event');
  }
  return await response.json();
}

export default function EventPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const [event, setEvent] = useState<EventWithDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const eventIdRef = useRef<string | null>(null);
  const activeRef = useRef(false);
  const issuedRef = useRef(0);
  // Sequence of the newest full load (or denial) applied, and of the newest zone-only merge applied.
  const appliedRef = useRef(0);
  const zoneMergeRef = useRef(0);
  const isAdmin = event?.viewer_is_admin === true;

  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
    };
  }, []);

  /** Fetches and applies the event; access loss clears it, transient failures throw and leave it as is. */
  const loadEvent = useCallback(async (eventId: string) => {
    const seq = ++issuedRef.current;
    const isCurrent = () => activeRef.current && eventIdRef.current === eventId && seq > appliedRef.current;
    try {
      const eventData = await fetchEvent(eventId);
      if (!isCurrent()) return;
      appliedRef.current = seq;
      setEvent((prev) => {
        if (seq < appliedRef.current) return prev;
        return seq < zoneMergeRef.current && prev && prev.id === eventId
          ? { ...eventData, players: mergeZoneFields(eventData.players, prev.players) }
          : eventData;
      });
      setLoadFailed(false);
    } catch (error) {
      if (!isCurrent()) return;
      if (!(error instanceof EventAccessLostError)) throw error;
      console.error('Lost access to event:', error);
      appliedRef.current = seq;
      setEvent(null);
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    const loadData = async () => {
      const { eventId } = await params;
      eventIdRef.current = eventId;

      try {
        await loadEvent(eventId);
      } catch (error) {
        console.error('Failed to load event:', error);
        if (activeRef.current && eventIdRef.current === eventId) setLoadFailed(true);
      } finally {
        if (activeRef.current && eventIdRef.current === eventId) setLoading(false);
      }
    };

    loadData();
  }, [params, loadEvent]);

  const handleStatusUpdate = useCallback(async () => {
    // Re-fetch the full event to get updated data including teams
    if (eventIdRef.current) {
      setLoading(true);
      try {
        await loadEvent(eventIdRef.current);
      } catch (error) {
        console.error('Failed to refresh event:', error);
      } finally {
        if (activeRef.current) setLoading(false);
      }
    }
  }, [loadEvent]);

  // The header and starting zones load qualification data themselves, so saves in the roster tell them.
  const [qualificationSaves, setQualificationSaves] = useState(0);
  const handleQualificationSaved = useCallback(() => setQualificationSaves((count) => count + 1), []);
  const [paymentSaves, setPaymentSaves] = useState(0);
  const handlePaymentSaved = useCallback(() => setPaymentSaves((count) => count + 1), []);
  const [distanceSaves, setDistanceSaves] = useState(0);

  const handlePlayersUpdate = useCallback((players: EventWithDetails['players']) => {
    setEvent(prev => prev ? { ...prev, players } : null);
  }, []);

  // Quiet re-fetch (no loading skeleton), e.g. after a handicap edit on one entry.
  const handleRefresh = useCallback(async () => {
    if (!eventIdRef.current) return;
    try {
      await loadEvent(eventIdRef.current);
    } catch (error) {
      console.error('Failed to refresh event:', error);
    }
  }, [loadEvent]);

  const handleHandicapEntriesChanged = useCallback(async () => {
    setDistanceSaves((count) => count + 1);
    await handleRefresh();
  }, [handleRefresh]);

  // Merge only zone fields from a refreshed event so concurrent payment or roster edits are never undone,
  // unless the event's status changed (e.g. another admin started the bracket), in which case apply the full event.
  const handleZonesConfirmed = useCallback(async () => {
    const eventId = eventIdRef.current;
    if (!eventId) return;
    const seq = ++issuedRef.current;
    const isCurrent = () =>
      activeRef.current && eventIdRef.current === eventId && seq > appliedRef.current && seq > zoneMergeRef.current;
    try {
      const refreshed = await fetchEvent(eventId);
      if (!isCurrent()) return;
      zoneMergeRef.current = seq;
      setEvent((prev) => {
        if (!prev || prev.id !== eventId || seq < appliedRef.current) return prev;
        if (refreshed.status !== prev.status) {
          appliedRef.current = Math.max(appliedRef.current, seq);
          return refreshed;
        }
        return { ...prev, players: mergeZoneFields(prev.players, refreshed.players) };
      });
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof EventAccessLostError) {
        console.error('Lost access to event:', error);
        appliedRef.current = seq;
        setEvent(null);
        setLoadFailed(true);
        return;
      }
      console.error('Failed to refresh zones:', error);
    }
  }, []);

  if (!loading && !event && loadFailed) {
    return (
      <div className="mx-auto max-w-[1200px] px-4 pt-8 pb-14 md:px-6">
        <div role="alert" className="flex max-w-xl flex-col gap-3 rounded-2xl border bg-card p-5">
          <h1 className="text-lg font-bold">Couldn&apos;t open this event</h1>
          <p className="text-sm text-muted-foreground">It may have been removed, or your access may have changed.</p>
          <Link
            href="/admin/leagues"
            className="inline-flex min-h-8 items-center gap-1 self-start text-sm font-semibold text-info hover:underline"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            Back to leagues
          </Link>
        </div>
      </div>
    );
  }

  if (loading || !event) {
    return (
      <div className="mx-auto max-w-[1200px] px-4 pt-8 pb-14 md:px-6">
        {/* Back link skeleton */}
        <Skeleton className="h-5 w-28 mb-4" />

        {/* Event header skeleton */}
        <div className="flex flex-col gap-[18px]">
          <div className="flex items-center justify-between gap-6 rounded-[18px] border px-[30px] py-[26px]">
            <div className="space-y-2.5">
              <Skeleton className="h-14 w-64" />
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-80" />
            </div>
            <Skeleton className="hidden h-[60px] w-72 sm:block" />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Skeleton className="h-8 w-full max-w-[624px]" />
            <Skeleton className="h-11 w-36" />
          </div>
          <div className="grid grid-cols-2 gap-4 border-t pt-4 sm:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="space-y-1.5">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-8 w-16" />
              </div>
            ))}
          </div>
        </div>

        {/* Content section skeleton */}
        <div className="mt-8 space-y-4">
          <Skeleton className="h-10 w-48" />
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="border rounded-lg p-4 space-y-3">
                <Skeleton className="h-6 w-32" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-9 w-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const secondChance = !isAdmin ? null
    : event.link_type === 'second_chance'
      ? <SecondChanceRosterPanel event={event} onPlayersAdded={handleRefresh} />
      : event.status === 'bracket' || event.status === 'completed'
        ? <SecondChancePanel event={event} />
        : null;

  const content = (
    <>
      <EventHeader event={event} onStatusUpdate={handleStatusUpdate} qualificationSaves={qualificationSaves} />
      {secondChance && <div className="mt-6">{secondChance}</div>}
      <div className="mt-8">
        <EventContent
          event={event}
          isAdmin={isAdmin}
          qualificationSaves={qualificationSaves}
          paymentSaves={paymentSaves}
          distanceSaves={distanceSaves}
          onPlayersUpdate={handlePlayersUpdate}
          onQualificationSaved={handleQualificationSaved}
          onPaymentSaved={handlePaymentSaved}
          onZonesConfirmed={handleZonesConfirmed}
          onRefresh={handleRefresh}
        />
      </div>
    </>
  );
  const body = event.status === 'bracket'
    ? <EventBracketProvider eventId={event.id}>{content}</EventBracketProvider>
    : content;

  return (
    <div className="mx-auto max-w-[1200px] px-4 pt-8 pb-14 md:px-6">
      <Link
        href={`/admin/leagues/${event.league_id}`}
        className="inline-flex min-h-8 items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-3"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        Back to league
      </Link>
      {isAdmin && event.handicap_enabled ? (
        <EventHandicapProvider event={event} onEntriesChanged={handleHandicapEntriesChanged}>{body}</EventHandicapProvider>
      ) : body}
    </div>
  );
}
