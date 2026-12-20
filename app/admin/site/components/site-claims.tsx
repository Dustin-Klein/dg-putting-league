'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, RefreshCw, TriangleAlert } from 'lucide-react';
import type { SitePlayerClaim } from '@/lib/types/player-claim';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { StatusBadge } from '@/components/status-badge';
import { formatShortDate } from '@/lib/utils/date-utils';
import {
  CLAIM_APPROVE_REASONS,
  CLAIM_REJECT_REASONS,
  LINK_REMOVAL_REASONS,
  SiteAdminApiError,
  errorMessage,
  formatTimestamp,
  siteAdminFetch,
} from './site-admin-api';
import { ActionDialog, plural, useAccessRecheck, type ReasonOption } from './oversight-shared';
import { TargetValue } from './target-value';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; claims: SitePlayerClaim[]; refreshError?: string }
  | { kind: 'error'; message: string }
  | { kind: 'leaving' };

type Action = 'approve' | 'reject' | 'remove';
type Target = { action: Action; claim: SitePlayerClaim };

const accountLabel = (claim: SitePlayerClaim) => claim.email ?? 'Account without email';
const playerLabel = ({ player }: SitePlayerClaim) => `#${player.player_number} ${player.full_name}`;

export function SiteClaims() {
  const recheck = useAccessRecheck();
  const { toast } = useToast();
  const [state, setState] = useState<State>({ kind: 'loading' });
  // Holds the claim itself, so the dialog survives a reload that no longer lists it.
  const [target, setTarget] = useState<Target | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const lastActedOn = useRef<SitePlayerClaim | null>(null);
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

  // A decided claim takes its focused button with it, so send focus to the heading instead of losing it.
  useEffect(() => {
    const acted = lastActedOn.current;
    if (target || !acted || state.kind !== 'ready') return;
    if (state.claims.some((claim) => claim.id === acted.id && claim.status === acted.status)) return;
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
  const waiting = claims.filter((claim) => claim.status === 'pending');
  const linked = claims.filter((claim) => claim.status === 'approved');

  const rowFor = (claim: SitePlayerClaim) => (
    <ClaimRow
      key={claim.id}
      claim={claim}
      rivals={claims.filter((other) => other.id !== claim.id && other.player.id === claim.player.id)}
      onAction={(action) => {
        lastActedOn.current = claim;
        setTarget({ action, claim });
      }}
    />
  );

  return (
    <div className="flex flex-col gap-8">
      {state.refreshError && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          Couldn&apos;t refresh: {state.refreshError}
        </p>
      )}

      <section aria-labelledby="site-claims-waiting" className="flex flex-col gap-3">
        <div className="flex items-end justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <h2 id="site-claims-waiting" ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">
              Waiting for a decision
            </h2>
            <p role="status" className="text-sm text-muted-foreground">
              {plural(waiting.length, 'request')}
              {waiting.length > 1 && ', oldest first'}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw aria-hidden="true" />
            Refresh
          </Button>
        </div>
        {waiting.length === 0 ? (
          <EmptyNote>No requests are waiting</EmptyNote>
        ) : (
          <ol aria-labelledby="site-claims-waiting" className="m-0 flex list-none flex-col gap-3 p-0">
            {waiting.map(rowFor)}
          </ol>
        )}
      </section>

      <section aria-labelledby="site-claims-linked" className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 id="site-claims-linked" className="text-xl font-bold">
            Linked players
          </h2>
          <p className="text-sm text-muted-foreground">{plural(linked.length, 'player')}</p>
        </div>
        {linked.length === 0 ? (
          <EmptyNote>No players are linked to an account yet</EmptyNote>
        ) : (
          <ul aria-labelledby="site-claims-linked" className="m-0 flex list-none flex-col gap-3 p-0">
            {linked.map(rowFor)}
          </ul>
        )}
      </section>

      {target && (
        <ClaimDialog
          key={`${target.action}-${target.claim.id}`}
          {...target}
          onClose={() => setTarget(null)}
          onReload={() => void load()}
          onAccessLost={leave}
        />
      )}
    </div>
  );
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border-[1.5px] border-dashed border-input px-[18px] py-4 text-[15px] font-bold">{children}</div>
  );
}

function ClaimRow({
  claim,
  rivals,
  onAction,
}: {
  claim: SitePlayerClaim;
  /** Other requests and links for the same player. */
  rivals: SitePlayerClaim[];
  onAction: (action: Action) => void;
}) {
  const { player, leagues, accountAvailable } = claim;
  const pending = claim.status === 'pending';
  const link = rivals.find((rival) => rival.status === 'approved');
  const requests = rivals.filter((rival) => rival.status === 'pending');
  const about = `${accountLabel(claim)} and ${playerLabel(claim)}`;
  const unavailableId = `site-claim-${claim.id}-unavailable`;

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
          {link && <StatusBadge tone="warning">Already linked</StatusBadge>}
          {requests.length > 0 && (
            <StatusBadge tone="warning">{pending ? 'Several requests' : plural(requests.length, 'new request')}</StatusBadge>
          )}
        </div>
        {player.nickname && <p className="text-sm text-muted-foreground wrap-anywhere">Nickname: {player.nickname}</p>}
      </div>

      {(link || requests.length > 0) && (
        <div className="flex items-start gap-2 rounded-lg border border-warning/45 bg-warning/10 px-3 py-2 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          <div className="flex min-w-0 flex-col gap-1 wrap-anywhere">
            {link && <p>Linked to {accountLabel(link)}. Remove that link before approving this request.</p>}
            {requests.length > 0 && <p>Also requested by {requests.map(accountLabel).join(', ')}.</p>}
          </div>
        </div>
      )}

      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <div className="flex min-w-0 flex-col">
          <dt className="text-xs text-muted-foreground">Account</dt>
          <dd className="min-w-0 font-medium wrap-anywhere">
            <TargetValue label={accountLabel(claim)} id={claim.userId} idLabel="account ID" />
          </dd>
          <dd className="pt-1 text-muted-foreground">
            {pending || !claim.decidedAt ? 'Asked' : 'Linked'}{' '}
            <time dateTime={claim.decidedAt ?? claim.requestedAt}>{formatTimestamp(claim.decidedAt ?? claim.requestedAt)}</time>
          </dd>
        </div>
        <div className="flex min-w-0 flex-col">
          <dt className="text-xs text-muted-foreground">Where this player has played</dt>
          {leagues.length === 0 && <dd className="pt-1.5 text-muted-foreground">No nights played</dd>}
          {leagues.map((league) => (
            <dd key={league.leagueId} className="pt-1.5">
              <span className="font-medium wrap-anywhere">{league.name}</span>
              <span className="text-muted-foreground">
                {' · '}
                {plural(league.nights, 'night')}, last {formatShortDate(league.lastNight)}
              </span>
            </dd>
          ))}
        </div>
      </dl>

      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        {pending ? (
          <>
            <Button
              onClick={() => onAction('approve')}
              disabled={!accountAvailable}
              aria-label={`Approve ${about}`}
              aria-describedby={accountAvailable ? undefined : unavailableId}
            >
              Approve
            </Button>
            <Button variant="outline" onClick={() => onAction('reject')} aria-label={`Reject ${about}`}>
              Reject
            </Button>
            {!accountAvailable && (
              <p id={unavailableId} className="text-sm text-muted-foreground">
                This account was deleted or banned, so it can&apos;t be approved.
              </p>
            )}
          </>
        ) : (
          <Button
            variant="outline"
            className="text-destructive hover:text-destructive"
            onClick={() => onAction('remove')}
            aria-label={`Remove link between ${about}`}
          >
            Remove link
          </Button>
        )}
      </div>
    </li>
  );
}

const DIALOGS: Record<
  Action,
  { title: string; submit: string; done: string; reasons: ReasonOption<string>[]; text: string; destructive?: boolean }
> = {
  approve: {
    title: 'Approve this request?',
    submit: 'Approve',
    done: 'Player linked',
    reasons: CLAIM_APPROVE_REASONS,
    text: 'The player page stays public, and only the linked account sees that it is theirs.',
  },
  reject: {
    title: 'Reject this request?',
    submit: 'Reject',
    done: 'Request rejected',
    reasons: CLAIM_REJECT_REASONS,
    text: "The account isn't linked. They can see that the request wasn't approved, and can ask again.",
    destructive: true,
  },
  remove: {
    title: 'Remove this link?',
    submit: 'Remove link',
    done: 'Link removed',
    reasons: LINK_REMOVAL_REASONS,
    text: 'The player and all results stay. The account and the player can both be linked again.',
    destructive: true,
  },
};

function ClaimDialog({
  action,
  claim,
  onClose,
  onReload,
  onAccessLost,
}: Target & { onClose: () => void; onReload: () => void; onAccessLost: () => void }) {
  const { title, submit, done, reasons, text, destructive } = DIALOGS[action];
  return (
    <ActionDialog
      idPrefix={`site-claim-${action}`}
      thing="claim"
      title={title}
      description={text}
      submitLabel={submit}
      destructive={destructive}
      reasons={reasons}
      onClose={onClose}
      onDone={onReload}
      onReload={onReload}
      onAccessLost={onAccessLost}
      onSubmit={async ({ reason }) => {
        try {
          await siteAdminFetch(`/api/site-admin/player-claims/${encodeURIComponent(claim.id)}`, {
            method: action === 'remove' ? 'DELETE' : 'POST',
            json: action === 'remove' ? { reason } : { decision: action, reason },
          });
        } catch (error) {
          // The list is out of date; refresh it behind the dialog, which keeps showing the reason.
          if (error instanceof SiteAdminApiError && error.status === 409) onReload();
          throw error;
        }
        return { title: done, description: playerLabel(claim) };
      }}
    >
      <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Account</dt>
        <dd className="font-semibold wrap-anywhere">{accountLabel(claim)}</dd>
        <dt className="text-muted-foreground">Player</dt>
        <dd className="font-semibold wrap-anywhere">{playerLabel(claim)}</dd>
      </dl>
      {action === 'approve' && (
        <div className="flex flex-col gap-1 rounded-lg border border-warning/45 bg-warning/10 px-3 py-2 text-sm">
          <p className="font-bold">The email is not proof of who this is.</p>
          <p>
            Ask the player, in person or through a contact you already trust, whether they made this request from this account.
            Don&apos;t rely on a reply from the email above.
          </p>
        </div>
      )}
    </ActionDialog>
  );
}
