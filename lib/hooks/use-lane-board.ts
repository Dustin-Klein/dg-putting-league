import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { EventStatus } from '@/lib/types/event';
import type { LaneBoard } from '@/lib/types/lane-board';
import { safeStorageGet, safeStorageSet } from '@/lib/utils/safe-storage';
import { useCoalescedRefresh, type CoalescedRefresh } from './use-coalesced-refresh';

export const LANE_BOARD_POLL_MS = 30_000;
export const BRACKET_VIEW_KEY = 'bracket-view';

export type BracketViewChoice = 'bracket' | 'lanes';

export interface LaneBoardState {
  /** The view to show: the saved choice, or the bracket while there is no lane board to offer. */
  view: BracketViewChoice;
  setView: (view: BracketViewChoice) => void;
  /** Whether to offer the choice at all. */
  available: boolean;
  board: LaneBoard | null;
  /** The last read failed. `board` still holds the one before it, if any. */
  failed: boolean;
  isRefreshing: boolean;
  refresh: () => void;
  /** Call for every realtime change of the event: refetches whichever view is showing. */
  onChange: () => void;
}

/**
 * The bracket pages' Lanes view. While it shows, only the board is refetched: on changes in this event
 * or its partner, and by a poll for what sends no realtime signal. The bracket is refetched on leaving it.
 */
export function useLaneBoard(
  eventId: string | null,
  /** Status in the page's own bracket data; undefined until that has loaded, or while its last read failed. */
  eventStatus: EventStatus | undefined,
  bracket: CoalescedRefresh
): LaneBoardState {
  const [choice, setChoice] = useState<BracketViewChoice>(() =>
    typeof window !== 'undefined' && safeStorageGet(sessionStorage, BRACKET_VIEW_KEY) === 'lanes' ? 'lanes' : 'bracket'
  );
  const [board, setBoard] = useState<LaneBoard | null>(null);
  const [failed, setFailed] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const completed = eventStatus === 'completed';
  // A completed event still has lanes to show while its partner plays.
  const available =
    eventStatus === 'bracket' || (completed && board?.event_status === 'completed' && board.lanes.length > 0);
  const showing = choice === 'lanes' && available;

  const load = useCallback(async (signal: AbortSignal) => {
    setIsRefreshing(true);
    try {
      const response = await fetch(`/api/public/event/${eventId}/lane-board`, { signal });
      // The event left bracket play, which the page learns from its bracket.
      if (response.status === 404 && !signal.aborted) bracket.refresh();
      if (!response.ok) throw new Error('Failed to load lanes');
      const next: LaneBoard = await response.json();
      if (signal.aborted) return;
      setBoard(next);
      setFailed(false);
    } catch {
      if (!signal.aborted) setFailed(true);
    } finally {
      if (!signal.aborted) setIsRefreshing(false);
    }
  }, [eventId, bracket]);
  // The key change on hiding the board also cancels a queued read.
  const { request, refresh, invalidate } = useCoalescedRefresh(load, showing || completed ? eventId : null);

  const partnerUnknown = completed && board?.event_status !== 'completed';
  useEffect(() => {
    if (partnerUnknown && !showing) refresh();
  }, [partnerUnknown, showing, refresh]);

  useEffect(() => {
    if (showing) refresh();
  }, [showing, refresh]);

  const polling = showing || (partnerUnknown && failed);
  useEffect(() => {
    if (!polling) return;
    const poll = () => {
      if (document.visibilityState === 'hidden') return;
      // A read still open from an earlier poll is likely stuck and would hold up this one.
      invalidate();
      refresh();
    };
    const timer = setInterval(poll, LANE_BOARD_POLL_MS);
    document.addEventListener('visibilitychange', poll);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [polling, refresh, invalidate]);

  // A ref, so that switching views does not resubscribe the page's channel and miss changes meanwhile.
  const showingRef = useRef(false);
  useEffect(() => {
    if (!showing) return;
    showingRef.current = true;
    return () => {
      showingRef.current = false;
      bracket.refresh();
    };
  }, [showing, bracket]);
  const onChange = useCallback(() => {
    if (showingRef.current) request();
    else bracket.request();
  }, [request, bracket]);

  useEffect(() => {
    if (showing && board && board.event_status !== eventStatus) bracket.refresh();
  }, [showing, board, eventStatus, bracket]);

  const partnerId = showing ? board?.partner_event_id : null;
  useEffect(() => {
    if (!partnerId) return;
    const supabase = createClient();
    const channel = supabase.channel(`lane-board-partner-${partnerId}`);
    // Deleted lanes reach onChange through the page's own channel, which cannot filter them by event.
    for (const table of ['bracket_match', 'lanes']) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'putting_league', table, filter: `event_id=eq.${partnerId}` },
        request
      );
    }
    // Catches what changed between the read that named the partner and the subscription.
    channel.subscribe((status) => { if (status === 'SUBSCRIBED') request(); });
    return () => { supabase.removeChannel(channel); };
  }, [partnerId, request]);

  const setView = (view: BracketViewChoice) => {
    setChoice(view);
    safeStorageSet(sessionStorage, BRACKET_VIEW_KEY, view);
  };

  return { view: showing ? 'lanes' : 'bracket', setView, available, board, failed, isRefreshing, refresh, onChange };
}
