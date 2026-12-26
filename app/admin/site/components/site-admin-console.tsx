'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Loader2 } from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import type { SiteAdminAccess, SiteAdminDashboard } from '@/lib/types/site-admin';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/status-badge';
import { AdminAccess } from './admin-access';
import { MfaGate } from './mfa-gate';
import { plural } from './oversight-shared';
import { PlayerCorrection } from './player-correction';
import { RecentActivity } from './recent-activity';
import { SiteAdminBoard } from './site-admin-board';
import { errorMessage, isAccessFailure, siteAdminFetch } from './site-admin-api';

type Phase =
  | { kind: 'gate'; requireCode?: boolean }
  | { kind: 'loading' }
  | { kind: 'ready'; data: SiteAdminDashboard; refreshError?: string }
  | { kind: 'denied' }
  | { kind: 'error'; message: string };

const CLAIMS_HREF = '/admin/site/claims';

const SHORTCUTS = [
  { href: '/admin/site/leagues', title: 'Leagues', text: 'Owners, admins and events for every league. Edit, transfer or delete.' },
  { href: '/admin/site/owners', title: 'Owners', text: 'Coverage and free nights for every account that owns a league.' },
  { href: '/admin/site/events', title: 'Events', text: 'Every event on the site. View, fix a date or location, or delete.' },
  { href: CLAIMS_HREF, title: 'Player claims', text: 'Review reports, see which accounts are linked to a player, and remove wrong links.' },
  { href: '/admin/site/deleted', title: 'Deleted', text: 'Every deleted event and league, with when it was deleted and by whom.' },
  { href: '/admin/site?view=access', title: 'Access & players', text: 'Correct player names and manage site admin access.' },
];

type Identity = { userId: string; sessionId: string | null };

/** The session_id claim separates a new sign-in from a refresh or MFA step-up of the same session. */
function identityOf(session: Session): Identity {
  let sessionId: string | null = null;
  try {
    const payload = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims: unknown = JSON.parse(atob(payload));
    if (claims && typeof claims === 'object' && 'session_id' in claims && typeof claims.session_id === 'string') {
      sessionId = claims.session_id;
    }
  } catch {
    sessionId = null;
  }
  return { userId: session.user.id, sessionId };
}

function sameIdentity(a: Identity, b: Identity): boolean {
  return a.userId === b.userId && (a.sessionId === null || b.sessionId === null || a.sessionId === b.sessionId);
}

export function SiteAdminConsole({ view = 'overview' }: { view?: 'overview' | 'access' }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: 'gate' });
  // Remounts the gate so setup secrets from a replaced session are dropped.
  const [gateKey, setGateKey] = useState(0);
  // Bumped whenever data must be discarded, so late responses can't repopulate the page.
  const generation = useRef(0);
  // The browser session this console belongs to, bound on the first auth event or dashboard load.
  const boundRef = useRef<Identity | null>(null);

  const leave = useCallback((next: Phase) => {
    generation.current += 1;
    setPhase(next);
  }, []);

  const signedOut = useCallback(() => {
    boundRef.current = null;
    leave({ kind: 'loading' });
    router.replace('/auth/login');
  }, [leave, router]);

  /** Another account or a fresh sign-in replaced the session; start over under it. */
  const rebind = useCallback(
    (current: Identity) => {
      boundRef.current = current;
      leave({ kind: 'gate' });
      setGateKey((n) => n + 1);
    },
    [leave]
  );

  /** Rechecks role and MFA after an auth-type failure. True when the dashboard was closed. */
  const handleAccessFailure = useCallback(
    async (error: unknown): Promise<boolean> => {
      if (!isAccessFailure(error)) return false;
      const run = generation.current;
      try {
        const access = await siteAdminFetch<SiteAdminAccess>('/api/site-admin/access');
        if (run !== generation.current) return true;
        if (!access.isSiteAdmin) {
          leave({ kind: 'denied' });
          return true;
        }
        if (!access.aal2) {
          leave({ kind: 'gate', requireCode: true });
          return true;
        }
        return false;
      } catch (recheckError) {
        if (run === generation.current) leave({ kind: 'error', message: errorMessage(recheckError) });
        return true;
      }
    },
    [leave]
  );

  const load = useCallback(async () => {
    const run = ++generation.current;
    try {
      const data = await siteAdminFetch<SiteAdminDashboard>('/api/site-admin');
      if (run !== generation.current) return;
      // Auth events can lag in background tabs, so confirm the stored session still matches this response.
      const { data: stored, error: sessionError } = await createClient().auth.getSession();
      if (run !== generation.current) return;
      if (sessionError) throw new Error("Couldn't confirm your sign-in. Try again.");
      if (!stored.session) {
        signedOut();
        return;
      }
      const current = identityOf(stored.session);
      if (boundRef.current && !sameIdentity(boundRef.current, current)) {
        rebind(current);
        return;
      }
      boundRef.current = current;
      if (data.userId !== current.userId) {
        leave({ kind: 'error', message: 'Your sign-in changed. Try again.' });
        return;
      }
      setPhase({ kind: 'ready', data });
    } catch (error) {
      if (run !== generation.current) return;
      if (await handleAccessFailure(error)) return;
      if (run !== generation.current) return;
      const message = errorMessage(error);
      // A failed refresh keeps the last good data on screen with a warning.
      setPhase((prev) => (prev.kind === 'ready' ? { ...prev, refreshError: message } : { kind: 'error', message }));
    }
  }, [handleAccessFailure, leave, rebind, signedOut]);

  const onVerified = useCallback(() => {
    setPhase({ kind: 'loading' });
    void load();
  }, [load]);

  const onDenied = useCallback(() => leave({ kind: 'denied' }), [leave]);

  useEffect(() => {
    const {
      data: { subscription },
    } = createClient().auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        signedOut();
        return;
      }
      const current = identityOf(session);
      if (!boundRef.current) boundRef.current = current;
      else if (!sameIdentity(boundRef.current, current)) rebind(current);
    });
    return () => subscription.unsubscribe();
  }, [rebind, signedOut]);

  return (
    <div className="flex flex-col gap-6">
      <SiteAdminBoard
        title="Site admin"
        description={
          view === 'access'
            ? 'Correct player names and manage who has site admin access. These changes are recorded.'
            : "Oversee every league and event. Changes made in site admin are recorded; work on an opened league or event page isn't."
        }
        section={phase.kind === 'ready' ? view : undefined}
        aside={
          phase.kind === 'ready' && (
            <StatusBadge tone="success" dot className="self-start sm:self-end">
              Two-factor verified
            </StatusBadge>
          )
        }
      />

      {phase.kind === 'gate' && (
        <MfaGate key={gateKey} onVerified={onVerified} onDenied={onDenied} requireCode={phase.requireCode} />
      )}

      {phase.kind === 'loading' && (
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading site admin…
        </div>
      )}

      {phase.kind === 'denied' && (
        <div className="flex max-w-xl flex-col gap-3 rounded-2xl border bg-card p-5" role="alert">
          <h2 className="text-lg font-bold">You don&apos;t have site admin access</h2>
          <p className="text-sm text-muted-foreground">Your access was removed or has ended.</p>
          <Button asChild variant="outline" className="self-start">
            <Link href="/admin/leagues">Manage leagues</Link>
          </Button>
        </div>
      )}

      {phase.kind === 'error' && (
        <div className="flex max-w-xl flex-col gap-3 rounded-2xl border bg-card p-5">
          <p role="alert" className="text-sm text-destructive">
            {phase.message}
          </p>
          <Button variant="outline" className="self-start" onClick={() => leave({ kind: 'gate' })}>
            Try again
          </Button>
        </div>
      )}

      {phase.kind === 'ready' && phase.refreshError && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2">
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t refresh: {phase.refreshError}
          </p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            Refresh
          </Button>
        </div>
      )}

      {phase.kind === 'ready' && view === 'access' && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
          <div className="min-w-0">
            <PlayerCorrection onChanged={() => void load()} onAccessFailure={handleAccessFailure} />
          </div>
          <div className="min-w-0">
            <AdminAccess dashboard={phase.data} onChanged={load} onAccessFailure={handleAccessFailure} />
          </div>
        </div>
      )}

      {phase.kind === 'ready' && view === 'overview' && (
        // Source order is the mobile order: shortcuts first, history below.
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          <ul aria-label="Site admin areas" className="m-0 flex list-none flex-col gap-3 p-0 lg:col-start-2 lg:row-start-1">
            {SHORTCUTS.map((shortcut) => (
              <li key={shortcut.href}>
                <Link
                  href={shortcut.href}
                  prefetch={false}
                  className="flex items-center justify-between gap-3 rounded-2xl border bg-card p-4 transition-colors hover:bg-accent sm:p-5"
                >
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold">{shortcut.title}</span>
                      {shortcut.href === CLAIMS_HREF && phase.data.openPlayerReports > 0 && (
                        <StatusBadge tone="warning">{plural(phase.data.openPlayerReports, 'open report')}</StatusBadge>
                      )}
                    </span>
                    <span className="text-sm text-muted-foreground">{shortcut.text}</span>
                  </span>
                  <ArrowRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          <div className="min-w-0 lg:col-start-1 lg:row-start-1">
            <RecentActivity audit={phase.data.audit} userId={phase.data.userId} />
          </div>
        </div>
      )}
    </div>
  );
}
