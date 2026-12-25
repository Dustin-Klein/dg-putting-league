import { useCallback, useEffect, useState } from 'react';
import type { SecondChanceSignup } from '@/lib/types/event';
import { useCoalescedRefresh } from './use-coalesced-refresh';

export const SECOND_CHANCE_POLL_MS = 15_000;

/**
 * Who can still sign up for the event's second chance, read now and every 15s while `enabled`.
 * Polled because sign-ups are not in the Realtime publication. A failed read keeps the last answer.
 */
export function useSecondChanceSignup(eventId: string, enabled: boolean) {
  const [signup, setSignup] = useState<SecondChanceSignup | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    const response = await fetch(`/api/public/event/${eventId}/second-chance`, { signal });
    if (!response.ok) return;
    const body: { signup: SecondChanceSignup | null } = await response.json();
    if (!signal.aborted) setSignup(body.signup);
  }, [eventId]);
  // The key change on disabling also cancels a queued read, which invalidate() would start.
  const { refresh, invalidate } = useCoalescedRefresh(load, enabled ? eventId : null);

  useEffect(() => {
    if (!enabled) return;
    refresh();
    const timer = setInterval(() => {
      // A read still open after a whole interval is stuck and would hold up every later one.
      invalidate();
      refresh();
    }, SECOND_CHANCE_POLL_MS);
    return () => clearInterval(timer);
  }, [enabled, refresh, invalidate]);

  return { signup: enabled ? signup : null, refresh };
}
