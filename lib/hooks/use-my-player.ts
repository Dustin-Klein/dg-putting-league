import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { MyPlayerClaim, MyPlayerState } from '@/lib/types/player-claim';
import { useCoalescedRefresh } from './use-coalesced-refresh';

export const MY_PLAYER_TIMEOUT_MS = 5_000;

type Player = MyPlayerClaim['player'];

export interface MyPlayer {
  /** The player linked to the signed-in account. Kept while reloading and when a reload fails. */
  player: Player | null;
  /** True until the session and link are known, and during every reload. Stays true if auth stalls. */
  loading: boolean;
  refresh: () => void;
}

/** Resolves to undefined when the server says nobody is signed in. */
async function fetchMyPlayer(signal: AbortSignal): Promise<Player | null | undefined> {
  const attempt = new AbortController();
  const abort = () => attempt.abort();
  signal.addEventListener('abort', abort);
  const timer = setTimeout(abort, MY_PLAYER_TIMEOUT_MS);
  try {
    const response = await fetch('/api/me/player', {
      cache: 'no-store',
      // The proxy answers signed-out API requests with a redirect to the sign-in page.
      redirect: 'manual',
      signal: attempt.signal,
    });
    if (response.type === 'opaqueredirect' || response.status === 401) return undefined;
    if (!response.ok) throw new Error('Failed to load the linked player');
    const { claim }: MyPlayerState = await response.json();
    return claim && claim.player;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

/** Who the viewer is, for personalizing pages. Signed-out and anonymous visitors make no request. */
export function useMyPlayer(): MyPlayer {
  // Undefined until the browser session is known, null when signed out or anonymous.
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [answer, setAnswer] = useState<{ userId: string; player: Player | null } | null>(null);
  const [reading, setReading] = useState(false);
  const tokenRef = useRef<string | undefined>(undefined);
  const rejectedRef = useRef<{ userId: string; token: string | undefined } | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    if (!userId) return;
    setReading(true);
    try {
      let token;
      let player;
      do {
        token = tokenRef.current;
        player = await fetchMyPlayer(signal);
        if (signal.aborted) return;
        // A 401 for a token that has since been replaced says nothing about the current session.
      } while (player === undefined && token !== tokenRef.current);
      rejectedRef.current = player === undefined ? { userId, token } : null;
      setAnswer({ userId, player: player ?? null });
    } catch {
      if (!signal.aborted) setAnswer(known => known?.userId === userId ? known : { userId, player: null });
    } finally {
      if (!signal.aborted) setReading(false);
    }
  }, [userId]);
  const { refresh } = useCoalescedRefresh(load, userId);

  useEffect(() => {
    const { data: { subscription } } = createClient().auth.onAuthStateChange((_event, session) => {
      const user = session?.user;
      const id = user && !user.is_anonymous ? user.id : null;
      tokenRef.current = session?.access_token;
      setUserId(id);
      setAnswer(known => known?.userId === id ? known : null);

      const rejected = rejectedRef.current;
      rejectedRef.current = null;
      // The server refused the previous token, so its replacement is worth another read.
      if (rejected && rejected.userId === id && rejected.token !== session?.access_token) refresh();
    });
    return () => subscription.unsubscribe();
  }, [refresh]);

  useEffect(() => {
    if (!userId) return;
    refresh();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [userId, refresh]);

  const current = userId && answer?.userId === userId ? answer : null;
  return {
    player: current?.player ?? null,
    loading: userId === undefined || (userId !== null && (!current || reading)),
    refresh,
  };
}
