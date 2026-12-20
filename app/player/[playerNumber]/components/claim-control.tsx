'use client';

import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { createClient } from '@/lib/supabase/client';
import type { MyPlayerState } from '@/lib/types/player-claim';
import { ReportDialog } from './report-dialog';

const API = '/api/me/player';
const LINK_CLASS = 'inline-flex min-h-9 items-center text-sm font-semibold underline underline-offset-4';

class ClaimRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function claimFetch(
  method: 'GET' | 'POST' | 'DELETE',
  body?: object,
  url = API,
): Promise<MyPlayerState> {
  const response = await fetch(url, {
    method,
    cache: 'no-store',
    // The proxy answers signed-out API requests with a redirect to the sign-in page.
    redirect: 'manual',
    headers: body && { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (response.type === 'opaqueredirect' || response.status === 401) {
    throw new ClaimRequestError(401, 'Something went wrong. Try again.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.claim === undefined) {
    throw new ClaimRequestError(response.status, data?.error || 'Something went wrong. Try again.');
  }
  return data;
}

interface ClaimControlProps {
  playerId: string;
  playerNumber: string;
}

/** Lets the visitor link this profile to their account. Shows nothing until their sign-in and link are known. */
export function ClaimControl({ playerId, playerNumber }: ClaimControlProps) {
  const [account, setAccount] = useState<{ id: string; email?: string } | null | undefined>(undefined);
  const accessTokenRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const {
      data: { subscription },
    } = createClient().auth.onAuthStateChange((_event, session) => {
      accessTokenRef.current = session?.access_token;
      const user = session?.user;
      setAccount(user && !user.is_anonymous ? { id: user.id, email: user.email } : null);
    });
    return () => subscription.unsubscribe();
  }, []);

  if (account === undefined) return null;
  if (account === null) {
    return (
      <Link href={`/auth/login?next=${encodeURIComponent(`/player/${playerNumber}`)}`} className={LINK_CLASS}>
        Is this you? Sign in to link this profile
      </Link>
    );
  }
  return (
    <AccountClaim
      key={`${account.id}:${playerId}`}
      email={account.email}
      playerId={playerId}
      accessTokenRef={accessTokenRef}
      onSignedOut={() => setAccount(null)}
    />
  );
}

type Action = { kind: 'claim' | 'report' } | { kind: 'unlink'; claimId: string };

interface AccountClaimProps {
  playerId: string;
  email?: string;
  accessTokenRef: RefObject<string | undefined>;
  onSignedOut: () => void;
}

function AccountClaim({ playerId, email, accessTokenRef, onSignedOut }: AccountClaimProps) {
  const [state, setState] = useState<MyPlayerState | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Set on opening and kept apart from `confirming`, so the dialog's text holds while it closes.
  const [action, setAction] = useState<Action>({ kind: 'claim' });
  const [otherReport, setOtherReport] = useState<string>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signedOut = useRef(onSignedOut);
  const mounted = useRef(false);
  // False while sending and once the dialog starts closing, when its focused button is still mounted.
  const canSend = useRef(false);
  const region = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    let token;
    do {
      token = accessTokenRef.current;
      try {
        setState(await claimFetch('GET', undefined, `${API}?playerId=${encodeURIComponent(playerId)}`));
        return;
      } catch (failure) {
        if (!mounted.current) return;
        if (!(failure instanceof ClaimRequestError && failure.status === 401)) {
          setState(null);
          return;
        }
      }
      // A 401 for a token that has since been replaced says nothing about the current session.
    } while (token !== accessTokenRef.current);
    signedOut.current();
  }, [playerId, accessTokenRef]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  const change = async (method: 'POST' | 'DELETE', body: object, url?: string) => {
    if (!canSend.current) return;
    canSend.current = false;
    const token = accessTokenRef.current;
    setBusy(true);
    setError(null);
    try {
      setState(await claimFetch(method, body, url));
      setNote('');
      setConfirming(false);
    } catch (failure) {
      if (!mounted.current) return;
      const status = failure instanceof ClaimRequestError ? failure.status : 0;
      if (status === 401 && token === accessTokenRef.current) {
        signedOut.current();
        return;
      }
      if (status === 409) {
        await load();
        setConfirming(false);
      } else {
        canSend.current = true;
      }
      setError(failure instanceof ClaimRequestError ? failure.message : 'Could not reach the server. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const confirm = (event: MouseEvent<HTMLButtonElement>, next: Action) => {
    opener.current = event.currentTarget;
    setAction(next);
    setOtherReport(state?.report && state.report.player.id !== playerId ? state.report.player.full_name : undefined);
    setError(null);
    canSend.current = true;
    setConfirming(true);
  };
  const changeOpen = (open: boolean) => {
    if (busy) return;
    canSend.current = open;
    setConfirming(open);
  };
  const returnFocus = (event: Event) => {
    event.preventDefault();
    (opener.current?.isConnected ? opener.current : region.current)?.focus();
  };
  const unlinking = action.kind === 'unlink';
  const errorNotice = error && (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  );

  return (
    <>
      <div
        ref={region}
        tabIndex={-1}
        role="group"
        aria-label="Your link to this profile"
        className="flex w-fit max-w-full flex-col gap-2 rounded-lg outline-hidden empty:hidden focus-visible:outline-[3px] focus-visible:outline-offset-4 focus-visible:outline-ring/50 focus-visible:outline-solid"
      >
        <ClaimStatus state={state} playerId={playerId} onConfirm={confirm} />
        {!confirming && errorNotice}
      </div>
      <ReportDialog
        open={confirming && action.kind === 'report'}
        busy={busy}
        error={errorNotice}
        email={email}
        replaces={otherReport}
        note={note}
        onNoteChange={setNote}
        onOpenChange={changeOpen}
        onCloseAutoFocus={returnFocus}
        onSend={() => void change('POST', { playerId, note }, `${API}/report`)}
      />
      <Dialog open={confirming && action.kind !== 'report'} onOpenChange={changeOpen}>
        <DialogContent onCloseAutoFocus={returnFocus}>
          <DialogHeader>
            <DialogTitle>{unlinking ? 'Unlink this profile?' : 'Is this you?'}</DialogTitle>
            <DialogDescription>
              {unlinking
                ? 'It will no longer be linked to your account, and someone else could claim it.'
                : "This links the profile to your account right away. It doesn't give you access to any league."}
            </DialogDescription>
          </DialogHeader>
          {!unlinking && email && (
            <p className="min-w-0 text-center text-sm wrap-anywhere sm:text-left">
              Signed in as <span className="font-semibold">{email}</span>
            </p>
          )}
          {!unlinking && otherReport && (
            <p className="min-w-0 text-center text-sm wrap-anywhere sm:text-left">
              This removes your report for {otherReport}.
            </p>
          )}
          {errorNotice}
          <DialogFooter>
            <Button variant="outline" onClick={() => changeOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              onClick={() =>
                void (action.kind === 'unlink'
                  ? change('DELETE', { claimId: action.claimId })
                  : change('POST', { playerId }))
              }
              // Not `disabled`, which would drop focus out of the dialog; `change` ignores repeats.
              aria-disabled={busy}
              className="aria-disabled:opacity-50"
            >
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              {unlinking ? 'Unlink' : 'Link profile'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

interface ClaimStatusProps {
  state: MyPlayerState | null;
  playerId: string;
  onConfirm: (event: MouseEvent<HTMLButtonElement>, action: Action) => void;
}

// Keys give each state its own button, so focus returning to the opener can't land on a different action.
function ClaimStatus({ state, playerId, onConfirm }: ClaimStatusProps) {
  if (!state) return null;
  const { claim, claimed, report } = state;

  if (claim) {
    if (claim.player.id !== playerId) return null;
    return (
      <div key="linked" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <p className="font-semibold text-success">This is you</p>
        <Button variant="outline" size="sm" onClick={(event) => onConfirm(event, { kind: 'unlink', claimId: claim.id })}>
          Unlink
        </Button>
      </div>
    );
  }
  if (!claimed) {
    return (
      <Button
        key="free"
        variant="outline"
        size="sm"
        className="w-fit"
        onClick={(event) => onConfirm(event, { kind: 'claim' })}
      >
        Is this you?
      </Button>
    );
  }
  if (report?.player.id !== playerId) {
    return (
      <Button
        key="claimed"
        variant="outline"
        size="sm"
        className="w-fit"
        onClick={(event) => onConfirm(event, { kind: 'report' })}
      >
        Already claimed. Is this you?
      </Button>
    );
  }
  if (report.status === 'open') {
    return <p className="text-sm">You reported that this is you. A site admin will review it.</p>;
  }
  return (
    <div key="dismissed" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      <p>A site admin reviewed your report and didn&apos;t move this profile.</p>
      <Button variant="outline" size="sm" onClick={(event) => onConfirm(event, { kind: 'report' })}>
        Report again
      </Button>
    </div>
  );
}
