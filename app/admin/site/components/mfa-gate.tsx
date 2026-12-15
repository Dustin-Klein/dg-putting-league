'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Copy, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import type { SiteAdminAccess } from '@/lib/types/site-admin';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SESSION_ENDED_MESSAGE, SiteAdminApiError, siteAdminFetch } from './site-admin-api';

type GateState =
  | { step: 'checking' }
  | { step: 'challenge'; factorId: string }
  | { step: 'setup' }
  | { step: 'enroll'; factorId: string; qrSrc: string; secret: string }
  | { step: 'reauth' }
  | { step: 'failed'; sessionEnded?: boolean };

const FACTOR_NAME = 'DG Putting League';

function qrSource(qr: string): string {
  return qr.startsWith('data:') ? qr : `data:image/svg+xml;utf-8,${encodeURIComponent(qr)}`;
}

function verifyErrorMessage(status: number | undefined): string {
  if (status === 429) return 'Too many attempts. Wait a minute and try again.';
  return "That code didn't work. Check your authenticator app and try again.";
}

function fetchAccess() {
  return siteAdminFetch<SiteAdminAccess>('/api/site-admin/access');
}

function failure(error: unknown): GateState {
  return { step: 'failed', sessionEnded: error instanceof SiteAdminApiError && error.status === 401 };
}

/**
 * Brings the session to a server-confirmed TOTP AAL2 before any site admin data loads.
 * The local session's AAL is never trusted, so a stale AAL2 can't skip the gate.
 * Setup secrets live only in component state and are dropped once verified.
 */
export function MfaGate({
  onVerified,
  onDenied,
  requireCode = false,
}: {
  onVerified: () => void;
  onDenied: () => void;
  /** Set after the server rejected the session, so the gate never skips straight back to the dashboard. */
  requireCode?: boolean;
}) {
  const [state, setState] = useState<GateState>({ step: 'checking' });
  const [attempt, setAttempt] = useState(0);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const alreadyVerified = useEffectEvent(() => onVerified());
  const denied = useEffectEvent(() => onDenied());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const access = await fetchAccess();
      if (cancelled) return;
      if (!access.isSiteAdmin) {
        denied();
        return;
      }
      if (access.aal2 && !requireCode) {
        alreadyVerified();
        return;
      }
      const { data: factors, error: listError } = await createClient().auth.mfa.listFactors();
      if (listError) throw listError;
      const verified = factors.totp.find((factor) => factor.status === 'verified');
      if (!cancelled) setState(verified ? { step: 'challenge', factorId: verified.id } : { step: 'setup' });
    })().catch((checkError: unknown) => {
      if (!cancelled) setState(failure(checkError));
    });
    return () => {
      cancelled = true;
    };
  }, [attempt, requireCode]);

  const run = async (task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await task();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  // Started from a click, not an effect, so rerenders can't create extra factors.
  const startSetup = () =>
    run(async () => {
      const supabase = createClient();
      try {
        const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
        if (listError) throw listError;
        const verified = factors.totp.find((factor) => factor.status === 'verified');
        if (verified) {
          setState({ step: 'challenge', factorId: verified.id });
          return;
        }
        // Abandoned setups leave unverified factors; verified ones are never removed here.
        for (const factor of factors.all) {
          if (factor.factor_type === 'totp' && factor.status === 'unverified') {
            const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
            if (unenrollError) throw unenrollError;
          }
        }
        const { data, error: enrollError } = await supabase.auth.mfa.enroll({
          factorType: 'totp',
          friendlyName: FACTOR_NAME,
          issuer: FACTOR_NAME,
        });
        if (enrollError) throw enrollError;
        setState({ step: 'enroll', factorId: data.id, qrSrc: qrSource(data.totp.qr_code), secret: data.totp.secret });
      } catch {
        setError("Couldn't start authenticator setup. Try again.");
      }
    });

  const submitCode = (event: React.FormEvent) => {
    event.preventDefault();
    if (state.step !== 'challenge' && state.step !== 'enroll') return;
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    const { factorId } = state;
    return run(async () => {
      const { error: verifyError } = await createClient().auth.mfa.challengeAndVerify({ factorId, code });
      setCode('');
      if (verifyError) {
        setError(verifyErrorMessage(verifyError.status));
        return;
      }
      setState({ step: 'checking' });
      try {
        const access = await fetchAccess();
        if (!access.isSiteAdmin) onDenied();
        else if (access.aal2) onVerified();
        // A verified code the server still rejects can't be fixed by another code; retrying would loop.
        else setState({ step: 'reauth' });
      } catch (checkError) {
        setState(failure(checkError));
      }
    });
  };

  const signOut = () =>
    run(async () => {
      // The console's auth listener moves to sign-in once the session ends.
      const { error: signOutError } = await createClient().auth.signOut();
      if (signOutError) setError("Couldn't sign out. Try again.");
    });

  if (state.step === 'checking') {
    return (
      <GateCard title="Checking two-factor authentication">
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Checking your sign-in…
        </div>
      </GateCard>
    );
  }

  if (state.step === 'reauth') {
    return (
      <GateCard title="Sign in again">
        <p role="alert" className="text-sm text-muted-foreground">
          Site admin couldn&apos;t confirm two-factor for this sign-in. Sign out, sign back in, then enter a new code.
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button className="self-start" onClick={signOut} disabled={busy}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          Sign out
        </Button>
      </GateCard>
    );
  }

  if (state.step === 'failed') {
    return (
      <GateCard title="Two-factor authentication">
        <p role="alert" className="text-sm text-destructive">
          {state.sessionEnded
            ? SESSION_ENDED_MESSAGE
            : "Couldn't check your two-factor status. Check your connection and try again."}
        </p>
        <Button
          variant="outline"
          className="self-start"
          onClick={() => {
            setState({ step: 'checking' });
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </GateCard>
    );
  }

  if (state.step === 'setup') {
    return (
      <GateCard title="Set up two-factor authentication">
        <p className="text-sm text-muted-foreground">
          Site admin requires an authenticator app (such as 1Password, Google Authenticator or Authy). You&apos;ll
          scan a QR code, then enter a 6-digit code to finish.
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button className="self-start" onClick={startSetup} disabled={busy}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          Set up authenticator
        </Button>
      </GateCard>
    );
  }

  const codeForm = (
    <form onSubmit={submitCode} className="flex flex-col gap-2" noValidate>
      <Label htmlFor="site-admin-totp">6-digit code</Label>
      <div className="flex flex-wrap gap-2">
        <Input
          id="site-admin-totp"
          name="totp"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'site-admin-totp-error' : undefined}
          className="w-40 font-score text-2xl tracking-[0.3em] tabular-nums"
          autoFocus
        />
        <Button type="submit" disabled={busy || code.length !== 6}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          Verify
        </Button>
      </div>
      {error && (
        <p id="site-admin-totp-error" role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );

  if (state.step === 'challenge') {
    return (
      <GateCard title="Verify it's you">
        <p className="text-sm text-muted-foreground">
          Enter the code from your authenticator app to open site admin.
        </p>
        {codeForm}
      </GateCard>
    );
  }

  return (
    <GateCard title="Set up two-factor authentication">
      <ol className="flex flex-col gap-5 text-sm">
        <li className="flex flex-col gap-3">
          <span className="font-semibold">1. Scan this QR code with your authenticator app.</span>
          {/* eslint-disable-next-line @next/next/no-img-element -- inline SVG data URL from Supabase Auth */}
          <img
            src={state.qrSrc}
            alt="QR code for your authenticator app"
            width={176}
            height={176}
            className="size-44 rounded-lg bg-white p-2"
          />
          <SetupKey secret={state.secret} />
        </li>
        <li className="flex flex-col gap-3">
          <span className="font-semibold">2. Enter the code it shows.</span>
          {codeForm}
        </li>
      </ol>
    </GateCard>
  );
}

function SetupKey({ secret }: { secret: string }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const grouped = secret.match(/.{1,4}/g)?.join(' ') ?? secret;

  return (
    <div className="flex flex-col gap-2">
      <span className="text-muted-foreground">Can&apos;t scan it? Enter this setup key instead.</span>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 rounded-md bg-muted px-2.5 py-1.5 font-mono text-sm break-all" translate="no">
          {shown ? grouped : <span aria-label="Hidden">•••• •••• •••• ••••</span>}
        </code>
        <Button type="button" variant="outline" size="sm" onClick={() => setShown((s) => !s)} aria-pressed={shown}>
          {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          {shown ? 'Hide key' : 'Show key'}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            navigator.clipboard?.writeText(secret).then(
              () => setCopied(true),
              () => setCopied(false)
            );
          }}
        >
          <Copy aria-hidden="true" />
          {copied ? 'Copied' : 'Copy key'}
        </Button>
      </div>
    </div>
  );
}

function GateCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby="site-admin-mfa-title" className="flex max-w-xl flex-col gap-4 rounded-2xl border bg-card p-5 sm:p-6">
      <div className="flex items-center gap-2.5">
        <ShieldCheck className="size-5 text-muted-foreground" aria-hidden="true" />
        <h2 id="site-admin-mfa-title" className="text-lg font-bold">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}
