import { useCallback, useEffect, useState } from 'react';
import type { SecondChanceAdminSignup, SecondChancePlayer, SecondChanceRoster, SecondChanceSignup } from '@/lib/types/event';
import { useMediaQuery } from './use-media-query';
import { useCoalescedRefresh } from './use-coalesced-refresh';

export const SECOND_CHANCE_POLL_MS = 15_000;
export const SHOW_SECOND_CHANCE_KEY = 'bracket-show-second-chance';

/** Tailwind's md, where the bracket pages offer Present on TV. */
const PRESENT_SCREENS = '(min-width: 768px)';

/** Player IDs are there when read as an admin. */
export type SecondChanceSignupView = SecondChanceSignup & Partial<SecondChanceAdminSignup>;

/**
 * Takes a player off the pending list. Resolves to an undo, which resolves to whether they are pending
 * again: they may have been entered or had their knockout reset meanwhile. Both reject with a message to show.
 */
export type RemoveSecondChancePlayer = (player: SecondChancePlayer) => Promise<() => Promise<boolean>>;

async function sendDecline(secondChanceId: string, playerId: string, method: 'PUT' | 'DELETE'): Promise<SecondChanceRoster> {
  const response = await fetch(`/api/event/${secondChanceId}/second-chance/declines/${playerId}`, { method });
  if (response.ok) return response.json();
  const body: { error?: string } = await response.json().catch(() => ({}));
  throw new Error(body.error || 'Request failed');
}

function withoutPlayer(signup: SecondChanceSignupView | null, playerId: string) {
  if (!signup?.pending_players) return signup;
  const pending_players = signup.pending_players.filter(({ player_id }) => player_id !== playerId);
  return { ...signup, pending_players, pending: pending_players.map(({ full_name }) => full_name) };
}

/**
 * Who can still sign up for the event's second chance, read now and every 15s while `enabled`.
 * Pauses while the tab is hidden and reads again as soon as it is shown.
 * Polled because sign-ups are not in the Realtime publication. A failed read keeps the last answer.
 * `admin` reads the organizers' endpoint, which `remove` needs.
 */
export function useSecondChanceSignup(eventId: string | null, enabled: boolean, admin = false) {
  const active = enabled && eventId !== null;
  const [signup, setSignup] = useState<SecondChanceSignupView | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    const url = admin ? `/api/event/${eventId}/second-chance/signup` : `/api/public/event/${eventId}/second-chance`;
    const response = await fetch(url, { signal });
    if (!response.ok) return;
    const body: { signup: SecondChanceSignupView | null } = await response.json();
    if (!signal.aborted) setSignup(body.signup);
  }, [eventId, admin]);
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

  const secondChanceId = signup?.second_chance_id;
  const remove = useCallback<RemoveSecondChancePlayer>(async ({ player_id }) => {
    if (!secondChanceId) throw new Error('Request failed');
    // A read still open may predate the change.
    const reread = () => {
      invalidate();
      refresh();
    };
    await sendDecline(secondChanceId, player_id, 'PUT');
    setSignup((prev) => (prev?.second_chance_id === secondChanceId ? withoutPlayer(prev, player_id) : prev));
    reread();
    return async () => {
      const { pending } = await sendDecline(secondChanceId, player_id, 'DELETE');
      reread();
      return pending.some((player) => player.player_id === player_id);
    };
  }, [secondChanceId, invalidate, refresh]);

  return { signup: active ? signup : null, refresh, remove };
}

export interface SecondChanceChoice {
  /** Null when there is nothing to sign up for, or the screen is too small to present on. */
  signup: SecondChanceSignupView | null;
  /** Only for admins. */
  remove?: RemoveSecondChancePlayer;
  /** Whether to list sign-ups in the TV view. Kept for the browser session. */
  show: boolean;
  toggle: () => void;
}

/** Second chance sign-ups for a bracket page and its TV view. Call once per page: each call polls. */
export function useSecondChance(eventId: string | null, { admin = false } = {}): SecondChanceChoice {
  const { signup, refresh, remove } = useSecondChanceSignup(eventId, useMediaQuery(PRESENT_SCREENS), admin);
  const [show, setShow] = useState(
    () => typeof window !== 'undefined' && sessionStorage.getItem(SHOW_SECOND_CHANCE_KEY) === 'true'
  );

  const toggle = () => {
    const next = !show;
    setShow(next);
    sessionStorage.setItem(SHOW_SECOND_CHANCE_KEY, String(next));
    if (next) refresh();
  };

  return { signup, remove: admin ? remove : undefined, show, toggle };
}
