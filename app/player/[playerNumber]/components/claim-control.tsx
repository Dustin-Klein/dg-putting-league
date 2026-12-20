'use client';

import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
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
import type { MyPlayerClaim } from '@/lib/types/player-claim';

const LINK_CLASS = 'inline-flex min-h-9 items-center text-sm font-semibold underline underline-offset-4';

class ClaimRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function claimFetch(method: 'GET' | 'POST' | 'DELETE', body?: object): Promise<MyPlayerClaim | null> {
  const response = await fetch('/api/me/player', {
    method,
    cache: 'no-store',
    // The proxy answers signed-out API requests with a redirect to the sign-in page.
    redirect: 'manual',
    headers: body && { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (response.type === 'opaqueredirect' || response.status === 401) throw new ClaimRequestError(401, 'Signed out');
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.claim === undefined) {
    throw new ClaimRequestError(response.status, data?.error || 'Something went wrong. Try again.');
  }
  return data.claim;
}

interface ClaimControlProps {
  playerId: string;
  playerNumber: string;
}

/** Lets the visitor ask for this profile. Shows nothing until their own sign-in and request are known. */
export function ClaimControl({ playerId, playerNumber }: ClaimControlProps) {
  const [account, setAccount] = useState<{ id: string; email?: string } | null | undefined>(undefined);

  useEffect(() => {
    const {
      data: { subscription },
    } = createClient().auth.onAuthStateChange((_event, session) => {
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
      key={account.id}
      email={account.email}
      playerId={playerId}
      // A late answer for a previous account must not sign out the current one.
      onSignedOut={() => setAccount((current) => (current?.id === account.id ? null : current))}
    />
  );
}

interface AccountClaimProps {
  playerId: string;
  email?: string;
  onSignedOut: () => void;
}

function AccountClaim({ playerId, email, onSignedOut }: AccountClaimProps) {
  const [claim, setClaim] = useState<MyPlayerClaim | null | undefined>(undefined);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signedOut = useRef(onSignedOut);
  const region = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    try {
      setClaim(await claimFetch('GET'));
    } catch (failure) {
      if (failure instanceof ClaimRequestError && failure.status === 401) signedOut.current();
      else setClaim(undefined);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const change = async (method: 'POST' | 'DELETE', body: object) => {
    setBusy(true);
    setError(null);
    try {
      setClaim(await claimFetch(method, body));
      setConfirming(false);
    } catch (failure) {
      const status = failure instanceof ClaimRequestError ? failure.status : 0;
      if (status === 401) {
        signedOut.current();
        return;
      }
      if (status === 409) {
        await load();
        setConfirming(false);
      }
      setError(failure instanceof ClaimRequestError ? failure.message : 'Could not reach the server. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const ask = (event: MouseEvent<HTMLButtonElement>) => {
    opener.current = event.currentTarget;
    setError(null);
    setConfirming(true);
  };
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
        <ClaimStatus
          claim={claim}
          playerId={playerId}
          busy={busy}
          onAsk={ask}
          onCancel={(claimId) => {
            // The cancel button is about to be disabled and replaced, which would drop focus.
            region.current?.focus();
            void change('DELETE', { claimId });
          }}
        />
        {!confirming && errorNotice}
      </div>
      <Dialog open={confirming} onOpenChange={(open) => !busy && setConfirming(open)}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (opener.current?.isConnected ? opener.current : region.current)?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Is this you?</DialogTitle>
            <DialogDescription>
              Ask to link this profile to your account. A site admin will see your account email and may get in touch
              to check it&apos;s you. The profile stays public either way.
            </DialogDescription>
          </DialogHeader>
          {email && (
            <p className="min-w-0 text-center text-sm wrap-anywhere sm:text-left">
              You&apos;re asking as <span className="font-semibold">{email}</span>
            </p>
          )}
          {errorNotice}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={busy}>
              Not now
            </Button>
            <Button onClick={() => void change('POST', { playerId })} disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              Send request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

interface ClaimStatusProps {
  claim: MyPlayerClaim | null | undefined;
  playerId: string;
  busy: boolean;
  onAsk: (event: MouseEvent<HTMLButtonElement>) => void;
  onCancel: (claimId: string) => void;
}

function ClaimStatus({ claim, playerId, busy, onAsk, onCancel }: ClaimStatusProps) {
  if (claim === undefined) return null;
  const here = claim?.player.id === playerId;

  if (!claim || (claim.status === 'rejected' && !here)) {
    return (
      <Button variant="outline" size="sm" className="w-fit" onClick={onAsk}>
        Is this you?
      </Button>
    );
  }
  if (!here) {
    if (claim.status === 'approved') return null;
    return (
      <Link href={`/player/${claim.player.player_number}`} className={LINK_CLASS}>
        You asked to link {claim.player.full_name}&apos;s profile
      </Link>
    );
  }
  if (claim.status === 'approved') return <p className="text-sm font-semibold text-success">This is you</p>;

  const pending = claim.status === 'pending';
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      <p role="status">
        {pending ? 'Waiting for a site admin to confirm this is you' : "Your request wasn't approved"}
      </p>
      <Button
        // A new element per action, so focus returning to "Ask again" can't land on "Cancel request".
        key={claim.status}
        variant="outline"
        size="sm"
        onClick={pending ? () => onCancel(claim.id) : onAsk}
        disabled={busy}
      >
        {pending ? 'Cancel request' : 'Ask again'}
      </Button>
    </div>
  );
}
