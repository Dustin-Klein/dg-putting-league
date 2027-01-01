'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '@/components/ui/use-toast';
import { useCoalescedRefresh } from '@/lib/hooks/use-coalesced-refresh';
import { createClient } from '@/lib/supabase/client';
import type { EventWithDetails } from '@/lib/types/event';
import type { EventStartingZones, StartingZoneSuggestion } from '@/lib/types/handicap';

export interface StartingZoneAssignment {
  event_player_id: string;
  zone: number;
  revision: string;
  expected_zone: number;
  expected_confirmed: boolean;
}

interface DraftPick {
  zone: number;
  revision: string;
  confirmed: boolean;
  currentZone: number;
  suggestedZone: number | null;
  scoreChanged: boolean;
}

const LOAD_FAILED = 'Couldn’t load starting zones.';
const SAVE_FAILED = 'Couldn’t save starting zones. Try again.';
const CONFLICT_FALLBACK = 'Starting zones changed. Check the list again.';

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error || fallback;
}

function draftApplies(
  draft: DraftPick | undefined,
  player: StartingZoneSuggestion,
  validZones: ReadonlySet<number>
): draft is DraftPick {
  return !!draft
    && player.suggested_zone !== null
    && draft.revision === player.revision
    && draft.confirmed === player.confirmed
    && draft.currentZone === player.current_zone
    && draft.suggestedZone === player.suggested_zone
    && draft.scoreChanged === player.score_changed
    && validZones.has(draft.zone);
}

export function effectiveZoneFor(
  player: StartingZoneSuggestion,
  drafts: Record<string, DraftPick>,
  validZones: ReadonlySet<number>
): number | null {
  if (player.suggested_zone === null) return null;
  const draft = drafts[player.event_player_id];
  if (draftApplies(draft, player, validZones)) return draft.zone;
  return player.confirmed && !player.score_changed ? player.current_zone : player.suggested_zone;
}

function pruneDrafts(
  current: Record<string, DraftPick>,
  nextData: EventStartingZones,
  clearIds: ReadonlySet<string> = new Set()
): Record<string, DraftPick> {
  const byId = new Map(nextData.players.map((p) => [p.event_player_id, p]));
  const validZones = new Set(nextData.zones.map((z) => z.zone));
  const kept: Record<string, DraftPick> = {};
  for (const [id, draft] of Object.entries(current)) {
    const player = clearIds.has(id) ? undefined : byId.get(id);
    if (player && draftApplies(draft, player, validZones)) kept[id] = draft;
  }
  return kept;
}

export function useStartingZones({
  event,
  qualificationSaves = 0,
  paymentSaves = 0,
  distanceSaves = 0,
  onZonesConfirmed,
}: {
  event: EventWithDetails;
  qualificationSaves?: number;
  paymentSaves?: number;
  distanceSaves?: number;
  onZonesConfirmed: () => void | Promise<void>;
}) {
  const { toast } = useToast();
  const active = event.viewer_is_admin === true
    && event.status === 'pre-bracket'
    && event.handicap_enabled
    && event.qualification_round_enabled
    && event.qualification_distance_ft != null;

  const [data, setData] = useState<EventStartingZones | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftPick>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<'all' | string | null>(null);
  const pendingConflictRef = useRef<string | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetch(`/api/event/${event.id}/starting-zones`, { signal, cache: 'no-store' });
      if (signal.aborted) return;
      if (!response.ok) {
        // The alert already shows the reason, so a later unmount must not repeat it.
        pendingConflictRef.current = null;
        setLoadError(await readError(response, LOAD_FAILED));
        return;
      }
      const loaded: EventStartingZones = await response.json();
      if (signal.aborted) return;
      setData(loaded);
      setDrafts((current) => pruneDrafts(current, loaded));
      setLoadError(null);
      const conflict = pendingConflictRef.current;
      pendingConflictRef.current = null;
      if (loaded.players.length === 0) {
        setActionError(null);
        if (conflict) {
          toast({ title: 'Could not confirm starting zones', description: conflict, variant: 'destructive' });
        }
      }
    } catch {
      if (signal.aborted) return;
      pendingConflictRef.current = null;
      setLoadError(LOAD_FAILED);
    }
  }, [event.id, toast]);

  // If a 409 caused the event status to change and unmount the card before GET finished, still surface the reason.
  useEffect(() => () => {
    const conflict = pendingConflictRef.current;
    if (conflict) {
      pendingConflictRef.current = null;
      toast({ title: 'Could not confirm starting zones', description: conflict, variant: 'destructive' });
    }
  }, [toast]);

  const refresh = useCoalescedRefresh(load, active ? event.id : null);

  // Initial load on mount / activation (separate from change detection so React StrictMode remounts reload).
  useEffect(() => {
    if (active) refresh.refresh();
  }, [active, refresh]);

  const playersSignature = useMemo(() => (
    `${event.qualification_distance_ft ?? ''}|` +
    event.players.map((p) => `${p.id}:${p.payment_type ?? ''}:${p.zone ?? ''}`).sort().join(',') +
    `|${[...(event.substituted_out_ids ?? [])].sort().join(',')}`
  ), [event.players, event.qualification_distance_ft, event.substituted_out_ids]);

  const prevRef = useRef({ qualificationSaves, paymentSaves, distanceSaves, playersSignature });
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { qualificationSaves, paymentSaves, distanceSaves, playersSignature };
    if (!active) return;
    if (
      prev.qualificationSaves !== qualificationSaves ||
      prev.paymentSaves !== paymentSaves ||
      prev.distanceSaves !== distanceSaves
    ) {
      refresh.invalidate();
      refresh.refresh();
    } else if (prev.playersSignature !== playersSignature) {
      refresh.request();
    }
  }, [active, qualificationSaves, paymentSaves, distanceSaves, playersSignature, refresh]);

  useEffect(() => {
    if (!active) return;
    const channel = createClient()
      .channel(`starting-zones-${event.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'putting_league', table: 'qualification_frames', filter: `event_id=eq.${event.id}` },
        () => refresh.request()
      )
      .subscribe();
    return () => { channel.unsubscribe(); };
  }, [active, event.id, refresh]);

  useEffect(() => {
    if (!active) return;
    const onFocus = () => refresh.request();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh.request();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, refresh]);

  const sortedZones = useMemo(() => [...(data?.zones ?? [])].sort((a, b) => a.zone - b.zone), [data?.zones]);
  const validZones = useMemo(() => new Set(sortedZones.map((z) => z.zone)), [sortedZones]);
  const players = useMemo(() => data?.players ?? [], [data?.players]);

  const readyUnconfirmed = players.flatMap((player) => {
    if (player.confirmed || player.suggested_zone === null) return [];
    const zone = effectiveZoneFor(player, drafts, validZones);
    if (zone === null) return [];
    return [{
      player,
      assignment: {
        event_player_id: player.event_player_id,
        zone,
        revision: player.revision,
        expected_zone: player.current_zone,
        expected_confirmed: player.confirmed,
      } satisfies StartingZoneAssignment,
    }];
  });

  const pickZone = (player: StartingZoneSuggestion, zone: number) => {
    pendingConflictRef.current = null;
    setActionError(null);
    setDrafts((cur) => ({
      ...cur,
      [player.event_player_id]: {
        zone,
        revision: player.revision,
        confirmed: player.confirmed,
        currentZone: player.current_zone,
        suggestedZone: player.suggested_zone,
        scoreChanged: player.score_changed,
      },
    }));
  };

  const confirm = async (target: 'all' | string, assignments: StartingZoneAssignment[], singleName?: string) => {
    if (assignments.length === 0) return;
    setSubmitting(target);
    pendingConflictRef.current = null;
    setActionError(null);
    try {
      const response = await fetch(`/api/event/${event.id}/starting-zones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignments }),
      });
      if (response.ok) {
        const refreshed: EventStartingZones = await response.json();
        refresh.invalidate();
        setData(refreshed);
        setLoadError(null);
        setActionError(null);
        setDrafts((cur) => pruneDrafts(cur, refreshed, new Set(assignments.map((a) => a.event_player_id))));
        toast(assignments.length === 1 && singleName
          ? { title: 'Starting zone confirmed', description: `${singleName}: Zone ${assignments[0].zone}` }
          : { title: 'Starting zones confirmed', description: `${assignments.length} starting ${assignments.length === 1 ? 'zone' : 'zones'} confirmed` });
        // Follow up with a coalesced read in case a score arrived while the POST was in flight.
        refresh.request();
        void onZonesConfirmed();
        return;
      }
      if (response.status === 409) {
        const reason = await readError(response, CONFLICT_FALLBACK);
        pendingConflictRef.current = reason;
        setActionError(reason);
        refresh.invalidate();
        refresh.refresh();
        void onZonesConfirmed();
        return;
      }
      setActionError(await readError(response, SAVE_FAILED));
    } catch {
      setActionError(SAVE_FAILED);
    } finally {
      setSubmitting(null);
    }
  };

  const retryLoad = () => {
    pendingConflictRef.current = null;
    setActionError(null);
    refresh.invalidate();
    refresh.refresh();
  };

  return {
    active,
    data,
    players,
    sortedZones,
    validZones,
    drafts,
    readyUnconfirmed,
    loadError,
    actionError,
    submitting,
    pickZone,
    confirm,
    retryLoad,
  };
}
