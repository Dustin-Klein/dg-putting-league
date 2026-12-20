'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, RefreshCw } from 'lucide-react';
import type { SitePlayerClaim } from '@/lib/types/player-claim';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { StatusBadge } from '@/components/status-badge';
import {
  LINK_REMOVAL_REASONS,
  SiteAdminApiError,
  errorMessage,
  formatTimestamp,
  siteAdminFetch,
} from './site-admin-api';
import { ActionDialog, plural, useAccessRecheck } from './oversight-shared';
import { TargetValue } from './target-value';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; claims: SitePlayerClaim[]; refreshError?: string }
  | { kind: 'error'; message: string }
  | { kind: 'leaving' };

const accountLabel = (claim: SitePlayerClaim) => claim.email ?? 'Account without email';
const playerLabel = ({ player }: SitePlayerClaim) => `#${player.player_number} ${player.full_name}`;

export function SiteClaims() {
  const recheck = useAccessRecheck();
  const { toast } = useToast();
  const [state, setState] = useState<State>({ kind: 'loading' });
  // Holds the claim itself, so the dialog survives a reload that no longer lists it.
  const [target, setTarget] = useState<SitePlayerClaim | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const lastActedOn = useRef<string | null>(null);
  // Only the latest load may update the list.
  const generation = useRef(0);
  const shown = useRef(false);

  const leave = useCallback(() => {
    generation.current += 1;
    shown.current = false;
    setTarget(null);
    setState({ kind: 'leaving' });
  }, []);

  const load = useCallback(async () => {
    const run = ++generation.current;
    try {
      const { claims } = await siteAdminFetch<{ claims: SitePlayerClaim[] }>('/api/site-admin/player-claims');
      if (run !== generation.current) return;
      shown.current = true;
      setState({ kind: 'ready', claims });
    } catch (error) {
      if (run !== generation.current) return;
      if (await recheck(error)) {
        leave();
        return;
      }
      if (run !== generation.current) return;
      const message = errorMessage(error);
      setState((prev) => (prev.kind === 'ready' ? { ...prev, refreshError: message } : { kind: 'error', message }));
      // The banner sits above the list; the toast reaches someone working further down.
      if (shown.current) toast({ title: "Couldn't refresh player claims", description: message, variant: 'destructive' });
    }
  }, [recheck, leave, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  // A removed link takes its focused button with it, so send focus to the heading instead of losing it.
  useEffect(() => {
    const acted = lastActedOn.current;
    if (target || !acted || state.kind !== 'ready') return;
    if (state.claims.some((claim) => claim.id === acted)) return;
    lastActedOn.current = null;
    if (document.activeElement === document.body) heading.current?.focus();
  }, [state, target]);

  if (state.kind === 'leaving') return null;

  if (state.kind === 'loading') {
    return (
      <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Loading player claims…
      </div>
    );
  }

  if (state.kind === 'error') {
    return (
      <div className="flex max-w-xl flex-col gap-3 rounded-2xl border bg-card p-5">
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
        <Button variant="outline" className="self-start" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  }

  const { claims } = state;

  return (
    <div className="flex flex-col gap-6">
      {state.refreshError && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          Couldn&apos;t refresh: {state.refreshError}
        </p>
      )}

      <section aria-labelledby="site-claims-linked" className="flex flex-col gap-3">
        <div className="flex items-end justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <h2 id="site-claims-linked" ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">
              Linked players
            </h2>
            <p role="status" className="text-sm text-muted-foreground">
              {plural(claims.length, 'player')}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw aria-hidden="true" />
            Refresh
          </Button>
        </div>
        {claims.length === 0 ? (
          <div className="rounded-xl border-[1.5px] border-dashed border-input px-[18px] py-4 text-[15px] font-bold">
            No players are linked to an account yet
          </div>
        ) : (
          <ul aria-labelledby="site-claims-linked" className="m-0 flex list-none flex-col gap-3 p-0">
            {claims.map((claim) => (
              <ClaimRow
                key={claim.id}
                claim={claim}
                onRemove={() => {
                  lastActedOn.current = claim.id;
                  setTarget(claim);
                }}
              />
            ))}
          </ul>
        )}
      </section>

      {target && (
        <RemoveLinkDialog
          key={target.id}
          claim={target}
          onClose={() => setTarget(null)}
          onReload={() => void load()}
          onAccessLost={leave}
        />
      )}
    </div>
  );
}

function ClaimRow({ claim, onRemove }: { claim: SitePlayerClaim; onRemove: () => void }) {
  const { player, accountAvailable } = claim;
  const linkedAt = claim.decidedAt ?? claim.requestedAt;

  return (
    <li className="flex flex-col gap-4 rounded-[14px] border bg-card px-4 py-4 sm:px-[22px]">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/player/${player.player_number}`}
            prefetch={false}
            className="min-w-0 text-lg font-bold wrap-anywhere underline-offset-2 hover:underline"
          >
            {playerLabel(claim)}
          </Link>
          {!accountAvailable && <StatusBadge tone="danger">Account unavailable</StatusBadge>}
        </div>
        {player.nickname && <p className="text-sm text-muted-foreground wrap-anywhere">Nickname: {player.nickname}</p>}
      </div>

      <dl className="flex min-w-0 flex-col text-sm">
        <dt className="text-xs text-muted-foreground">Account</dt>
        <dd className="min-w-0 font-medium wrap-anywhere">
          <TargetValue label={accountLabel(claim)} id={claim.userId} idLabel="account ID" />
        </dd>
        <dd className="pt-1 text-muted-foreground">
          Linked <time dateTime={linkedAt}>{formatTimestamp(linkedAt)}</time>
        </dd>
      </dl>

      <div className="border-t pt-3">
        <Button
          variant="outline"
          className="text-destructive hover:text-destructive"
          onClick={onRemove}
          aria-label={`Remove link between ${accountLabel(claim)} and ${playerLabel(claim)}`}
        >
          Remove link
        </Button>
      </div>
    </li>
  );
}

function RemoveLinkDialog({
  claim,
  onClose,
  onReload,
  onAccessLost,
}: {
  claim: SitePlayerClaim;
  onClose: () => void;
  onReload: () => void;
  onAccessLost: () => void;
}) {
  return (
    <ActionDialog
      idPrefix="site-claim-remove"
      thing="link"
      title="Remove this link?"
      description="The player and all results stay. Anyone signed in can then claim this player, including this account."
      submitLabel="Remove link"
      destructive
      reasons={LINK_REMOVAL_REASONS}
      onClose={onClose}
      onDone={onReload}
      onReload={onReload}
      onAccessLost={onAccessLost}
      onSubmit={async ({ reason }) => {
        try {
          await siteAdminFetch(`/api/site-admin/player-claims/${encodeURIComponent(claim.id)}`, {
            method: 'DELETE',
            json: { reason },
          });
        } catch (error) {
          // The list is out of date; refresh it behind the dialog, which keeps showing the reason.
          if (error instanceof SiteAdminApiError && error.status === 409) onReload();
          throw error;
        }
        return { title: 'Link removed', description: playerLabel(claim) };
      }}
    >
      <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Account</dt>
        <dd className="font-semibold wrap-anywhere">{accountLabel(claim)}</dd>
        <dt className="text-muted-foreground">Player</dt>
        <dd className="font-semibold wrap-anywhere">{playerLabel(claim)}</dd>
      </dl>
    </ActionDialog>
  );
}
