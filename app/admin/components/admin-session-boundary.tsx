'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { Session } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';

export type AdminSessionIdentity = { userId: string; sessionId: string };

type Seen =
  | { kind: 'trusted' }
  | { kind: 'pending' }
  | { kind: 'signed-out' }
  | { kind: 'session'; userId: string; sessionId: string | null };

/** The session_id claim separates a fresh sign-in (even by the same user) from a token refresh. */
function sessionIdOf(session: Session): string | null {
  try {
    const payload = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims: unknown = JSON.parse(atob(payload));
    if (claims && typeof claims === 'object' && 'session_id' in claims && typeof claims.session_id === 'string') {
      return claims.session_id;
    }
  } catch {
    // Unreadable token: fall back to comparing the user only.
  }
  return null;
}

function seenOf(session: Session | null): Seen {
  return session
    ? { kind: 'session', userId: session.user.id, sessionId: sessionIdOf(session) }
    : { kind: 'signed-out' };
}

function sameSeen(a: Seen, b: Seen): boolean {
  if (a.kind === 'session' && b.kind === 'session') return a.userId === b.userId && a.sessionId === b.sessionId;
  return a.kind === b.kind;
}

function matches(userId: string, sessionId: string, seen: Seen): boolean {
  return seen.kind === 'session' && seen.userId === userId && (seen.sessionId === null || seen.sessionId === sessionId);
}

const noSubscribe = () => () => {};

/**
 * Unmounts admin content rendered for another browser session (cross-tab sign-in, sign-out, back/forward
 * restore) and refetches it from the server. A stale-UI guard only; the server still authorizes every read.
 */
export function AdminSessionBoundary({
  identity,
  children,
}: {
  identity: AdminSessionIdentity | null;
  children: ReactNode;
}) {
  const router = useRouter();
  // False while hydrating server HTML, which was rendered from this request's cookies.
  const clientMounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  // A client-side mount may replay a cached payload from an earlier session, so it waits for a check.
  const [seen, setSeen] = useState<Seen>(() => (clientMounted ? { kind: 'pending' } : { kind: 'trusted' }));
  const refreshedFor = useRef<string | null>(null);
  const active = identity !== null;
  const serverUserId = identity?.userId ?? null;
  const serverSessionId = identity?.sessionId ?? null;

  useEffect(() => {
    if (!active) return;
    const { auth } = createClient();
    let latest = 0;
    const observe = (next: Seen) => setSeen((prev) => (sameSeen(prev, next) ? prev : next));

    const check = async () => {
      const run = ++latest;
      try {
        const { data, error } = await auth.getSession();
        if (run !== latest || error) return;
        observe(seenOf(data.session));
      } catch {
        // Keep the current state; the next auth event or focus check retries.
      }
    };

    const {
      data: { subscription },
    } = auth.onAuthStateChange((_event, session) => {
      latest += 1;
      observe(seenOf(session));
    });
    const onFocus = () => void check();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void check();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      observe({ kind: 'pending' });
      void check();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      latest += 1;
      subscription.unsubscribe();
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active]);

  useEffect(() => {
    if (serverUserId === null || serverSessionId === null) return;
    if (seen.kind === 'signed-out') {
      router.replace('/auth/login');
      return;
    }
    if (seen.kind !== 'session') return;
    if (matches(serverUserId, serverSessionId, seen)) {
      refreshedFor.current = null;
      return;
    }
    // One refresh per mismatch, so a server that still renders the old identity can't cause a loop.
    const pair = `${serverUserId}:${serverSessionId}>${seen.userId}:${seen.sessionId}`;
    if (refreshedFor.current === pair) return;
    refreshedFor.current = pair;
    router.refresh();
  }, [seen, serverUserId, serverSessionId, router]);

  if (serverUserId === null || serverSessionId === null) return children;
  if (seen.kind === 'trusted' || matches(serverUserId, serverSessionId, seen)) return children;
  if (seen.kind === 'pending') return null;

  return (
    <div className="mx-auto max-w-[1200px] px-4 pt-10 pb-14 md:px-6">
      <div role="status" className="flex max-w-xl flex-col gap-3 rounded-2xl border bg-card p-5">
        <h1 className="text-lg font-bold">
          {seen.kind === 'signed-out' ? 'You were signed out' : 'Your sign-in changed'}
        </h1>
        <p className="text-sm text-muted-foreground">
          {seen.kind === 'signed-out'
            ? 'Taking you to sign-in…'
            : 'Loading this page for the account now signed in…'}
        </p>
        {seen.kind === 'session' && (
          <Button variant="outline" className="self-start" onClick={() => window.location.reload()}>
            Reload
          </Button>
        )}
      </div>
    </div>
  );
}
