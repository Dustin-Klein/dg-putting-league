import { useCallback, useEffect, useState } from 'react';
import type { SecondChanceSignup } from '@/lib/types/event';
import { useMediaQuery } from './use-media-query';
import { useCoalescedRefresh } from './use-coalesced-refresh';

export const SECOND_CHANCE_POLL_MS = 15_000;
export const SHOW_SECOND_CHANCE_KEY = 'bracket-show-second-chance';

/** Tailwind's md, where the bracket pages offer Present on TV. */
const PRESENT_SCREENS = '(min-width: 768px)';

/**
 * Who can still sign up for the event's second chance, read now and every 15s while `enabled`.
 * Pauses while the tab is hidden and reads again as soon as it is shown.
 * Polled because sign-ups are not in the Realtime publication. A failed read keeps the last answer.
 */
export function useSecondChanceSignup(eventId: string | null, enabled: boolean) {
  const active = enabled && eventId !== null;
  const [signup, setSignup] = useState<SecondChanceSignup | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    const response = await fetch(`/api/public/event/${eventId}/second-chance`, { signal });
    if (!response.ok) return;
    const body: { signup: SecondChanceSignup | null } = await response.json();
    if (!signal.aborted) setSignup(body.signup);
  }, [eventId]);
  // The key change on disabling also cancels a queued read, which invalidate() would start.
  const { refresh, invalidate } = useCoalescedRefresh(load, active ? eventId : null);

  useEffect(() => {
    if (!active) return;
    refresh();
    const poll = () => {
      if (document.visibilityState === 'hidden') return;
      // A read still open from an earlier poll is likely stuck and would hold up this one.
      invalidate();
      refresh();
    };
    const timer = setInterval(poll, SECOND_CHANCE_POLL_MS);
    document.addEventListener('visibilitychange', poll);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [active, refresh, invalidate]);

  return { signup: active ? signup : null, refresh };
}

export interface SecondChanceChoice {
  /** Null when there is nothing to sign up for, or the screen is too small to present on. */
  signup: SecondChanceSignup | null;
  /** Whether to list sign-ups in the TV view. Kept for the browser session. */
  show: boolean;
  toggle: () => void;
}

/** Second chance sign-ups for a bracket page and its TV view. Call once per page: each call polls. */
export function useSecondChance(eventId: string | null): SecondChanceChoice {
  const { signup, refresh } = useSecondChanceSignup(eventId, useMediaQuery(PRESENT_SCREENS));
  const [show, setShow] = useState(
    () => typeof window !== 'undefined' && sessionStorage.getItem(SHOW_SECOND_CHANCE_KEY) === 'true'
  );

  const toggle = () => {
    const next = !show;
    setShow(next);
    sessionStorage.setItem(SHOW_SECOND_CHANCE_KEY, String(next));
    if (next) refresh();
  };

  return { signup, show, toggle };
}
