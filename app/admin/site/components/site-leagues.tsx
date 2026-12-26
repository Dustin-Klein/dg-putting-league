'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BadgeCheck, Gift, Loader2, Pencil, Trash2, UserCog, Users } from 'lucide-react';
import type { SiteLeagueAdmin, SiteLeagueCoverage, SiteLeagueRow } from '@/lib/types/site-admin';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { StatusBadge } from '@/components/status-badge';
import { isCoverageCurrent } from '@/lib/utils/coverage';
import { formatShortDate } from '@/lib/utils/date-utils';
import { cn } from '@/lib/utils/utils';
import { errorMessage, siteAdminFetch } from './site-admin-api';
import { plural, useAccessRecheck } from './oversight-shared';
import { CoverageDialog, coverageLabel } from './coverage-dialog';
import {
  DeleteLeagueDialog,
  EditLeagueDialog,
  LeagueAdminsDialog,
  TransferOwnerDialog,
  VERIFICATION_EXPLAINER,
  VerifyLeagueDialog,
} from './league-dialogs';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; leagues: SiteLeagueRow[]; refreshError?: string }
  | { kind: 'error'; message: string }
  | { kind: 'leaving' };

type LeagueAction = 'edit' | 'admins' | 'owner' | 'verify' | 'delete';
type Pending =
  | { action: LeagueAction; leagueId: string }
  // The owner as shown on the row: a refresh that brings a new owner must not redirect the change to them.
  | { action: 'coverage'; owner: SiteLeagueAdmin; coverage: SiteLeagueCoverage | null };

function matches(league: SiteLeagueRow, query: string) {
  return league.name.toLowerCase().includes(query) || (league.city?.toLowerCase().includes(query) ?? false);
}

export function SiteLeagues() {
  const recheck = useAccessRecheck();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [filter, setFilter] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  // Only the latest load may update the list.
  const generation = useRef(0);
  const shown = useRef(false);
  const { toast } = useToast();

  const leave = useCallback(() => {
    generation.current += 1;
    shown.current = false;
    setState({ kind: 'leaving' });
    setPending(null);
  }, []);

  const load = useCallback(async () => {
    const run = ++generation.current;
    try {
      const { leagues } = await siteAdminFetch<{ leagues: SiteLeagueRow[] }>('/api/site-admin/leagues');
      if (run !== generation.current) return;
      shown.current = true;
      setState({ kind: 'ready', leagues });
    } catch (error) {
      if (run !== generation.current) return;
      if (await recheck(error)) {
        leave();
        return;
      }
      if (run !== generation.current) return;
      const message = errorMessage(error);
      if (shown.current) {
        setState((prev) => (prev.kind === 'ready' ? { ...prev, refreshError: message } : { kind: 'error', message }));
        // The banner sits above the list; the toast reaches someone working further down.
        toast({ title: "Couldn't refresh leagues", description: message, variant: 'destructive' });
      } else {
        setState({ kind: 'error', message });
      }
    }
  }, [recheck, leave, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const reload = () => load();

  const replaceLeague = (updated: SiteLeagueRow) =>
    setState((prev) =>
      prev.kind === 'ready'
        ? { ...prev, leagues: prev.leagues.map((league) => (league.id === updated.id ? updated : league)) }
        : prev
    );

  const replaceCoverage = (ownerId: string, coverage: SiteLeagueCoverage | null) =>
    setState((prev) =>
      prev.kind === 'ready'
        ? {
            ...prev,
            leagues: prev.leagues.map((league) => (league.owner?.userId === ownerId ? { ...league, coverage } : league)),
          }
        : prev
    );

  if (state.kind === 'leaving') return null;

  if (state.kind === 'loading') {
    return (
      <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Loading leagues…
      </div>
    );
  }

  if (state.kind === 'error') {
    return (
      <div className="flex max-w-xl flex-col gap-3 rounded-2xl border bg-card p-5">
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
        <Button variant="outline" className="self-start" onClick={reload}>
          Try again
        </Button>
      </div>
    );
  }

  const { leagues } = state;
  const query = filter.trim().toLowerCase();
  const visible = query ? leagues.filter((league) => matches(league, query)) : leagues;
  const target = pending && pending.action !== 'coverage' ? leagues.find((league) => league.id === pending.leagueId) : undefined;
  const close = () => setPending(null);

  return (
    <section aria-labelledby="site-leagues-heading" className="flex flex-col gap-3">
      {state.refreshError && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2">
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t refresh: {state.refreshError}
          </p>
          <Button variant="outline" size="sm" onClick={reload}>
            Refresh
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2.5">
        <div className="flex flex-col gap-0.5">
          <h2 id="site-leagues-heading" className="text-xl font-bold">
            All leagues
          </h2>
          <p id="site-league-count" role="status" className="text-sm text-muted-foreground">
            {query ? `Showing ${visible.length} of ${plural(leagues.length, 'league')}` : plural(leagues.length, 'league')}
          </p>
          <p className="text-xs text-muted-foreground">{VERIFICATION_EXPLAINER}</p>
        </div>
        {leagues.length > 0 && (
          <div className="flex w-full flex-col gap-1.5 sm:w-[280px]">
            <Label htmlFor="site-league-filter">Find a league</Label>
            <Input
              id="site-league-filter"
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Name or city"
              autoComplete="off"
              aria-describedby="site-league-count"
            />
          </div>
        )}
      </div>

      {leagues.length === 0 ? (
        <div className="rounded-xl border-[1.5px] border-dashed border-input px-[18px] py-4 text-[15px] font-bold">
          No leagues on the site yet
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-[1.5px] border-dashed border-input px-[18px] py-4">
          <span className="text-[15px] font-bold">No leagues match &ldquo;{filter.trim()}&rdquo;</span>
          <Button variant="outline" onClick={() => setFilter('')}>
            Clear filter
          </Button>
        </div>
      ) : (
        <ol aria-labelledby="site-leagues-heading" className="m-0 flex list-none flex-col gap-3 p-0">
          {visible.map((league) => (
            <LeagueRow
              key={league.id}
              league={league}
              onAction={(action) => setPending({ action, leagueId: league.id })}
              onCoverage={(owner) => setPending({ action: 'coverage', owner, coverage: league.coverage })}
            />
          ))}
        </ol>
      )}

      {target && pending?.action === 'verify' && (
        <VerifyLeagueDialog
          key={`verify-${target.id}`}
          league={target}
          onClose={close}
          onDone={() => {}}
          onReload={reload}
          onAccessLost={leave}
          onUpdated={replaceLeague}
        />
      )}
      {pending?.action === 'coverage' && (
        <CoverageDialog
          key={`coverage-${pending.owner.userId}`}
          owner={pending.owner}
          coverage={pending.coverage}
          leagues={leagues.filter((league) => league.owner?.userId === pending.owner.userId)}
          onClose={close}
          onDone={reload}
          onReload={reload}
          onAccessLost={leave}
          onUpdated={(coverage) => replaceCoverage(pending.owner.userId, coverage)}
        />
      )}
      {target && pending && pending.action !== 'verify' && pending.action !== 'coverage' && (
        <LeagueDialog
          key={`${pending.action}-${target.id}`}
          action={pending.action}
          league={target}
          onClose={close}
          onDone={reload}
          onAccessLost={leave}
        />
      )}
    </section>
  );
}

function LeagueDialog({
  action,
  ...props
}: { action: Exclude<LeagueAction, 'verify'> } & Omit<React.ComponentProps<typeof EditLeagueDialog>, 'onReload'>) {
  const dialogProps = { ...props, onReload: props.onDone };
  if (action === 'edit') return <EditLeagueDialog {...dialogProps} />;
  if (action === 'admins') return <LeagueAdminsDialog {...dialogProps} />;
  if (action === 'owner') return <TransferOwnerDialog {...dialogProps} />;
  return <DeleteLeagueDialog {...dialogProps} />;
}

function LeagueRow({
  league,
  onAction,
  onCoverage,
}: {
  league: SiteLeagueRow;
  onAction: (action: LeagueAction) => void;
  onCoverage: (owner: SiteLeagueAdmin) => void;
}) {
  const { owner } = league;
  const admins = league.admins.filter((admin) => admin.role === 'admin');
  const live = league.liveEventId !== null;
  const now = new Date();

  return (
    <li className={cn('overflow-hidden rounded-[14px] border bg-card', live && 'border-[1.5px] border-success')}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2.5 px-4 pt-4 pb-3 sm:px-[22px]">
        <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <Link href={`/admin/leagues/${league.id}`} prefetch={false} className="text-lg font-bold break-words hover:underline">
              {league.name}
            </Link>
            {live && (
              <StatusBadge tone="success" dot>
                Live
              </StatusBadge>
            )}
            {league.historyVerified ? (
              <StatusBadge tone="neutral">Verified history</StatusBadge>
            ) : (
              <StatusBadge tone="outline">Unverified</StatusBadge>
            )}
          </div>
          <span className="text-sm text-muted-foreground">
            {[league.city, plural(league.eventCount, 'event')].filter(Boolean).join(' · ')}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {live && league.liveEventId && (
            <Link
              href={`/admin/event/${league.liveEventId}`}
              prefetch={false}
              className="inline-flex min-h-9 items-center text-[15px] font-semibold text-success hover:underline"
            >
              Live event →
            </Link>
          )}
          <Button variant="outline" asChild>
            <Link href={`/admin/leagues/${league.id}`} prefetch={false} aria-label={`Manage league ${league.name}`}>
              Manage
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 px-4 pb-3.5 text-sm sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1.4fr)_auto_auto_auto] sm:px-[22px]">
        <Fact label="Owner" className="col-span-2 sm:col-span-1">
          {owner ? (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="break-all">{owner.email ?? 'Account without email'}</span>
              <StatusBadge tone={league.coverage && isCoverageCurrent(league.coverage, now) ? 'neutral' : 'outline'} className="whitespace-normal">
                {coverageLabel(league.coverage, now)}
              </StatusBadge>
            </span>
          ) : (
            <span className="text-destructive">No owner</span>
          )}
        </Fact>
        <Fact label={admins.length === 1 ? 'Admin' : 'Admins'} className="col-span-2 sm:col-span-1">
          {admins.length === 0 ? (
            <span className="text-muted-foreground">None</span>
          ) : (
            <span className="break-all">{admins.map((admin) => admin.email ?? 'Account without email').join(', ')}</span>
          )}
        </Fact>
        <Fact label="Active / total">
          <span className="font-score text-xl leading-none font-bold tabular-nums">
            {league.activeEventCount}
            <span className="text-muted-foreground"> / {league.eventCount}</span>
          </span>
        </Fact>
        <Fact label="Next">{league.nextEventDate ? formatShortDate(league.nextEventDate) : '—'}</Fact>
        <Fact label="Last">{league.lastEventDate ? formatShortDate(league.lastEventDate) : '—'}</Fact>
      </dl>

      {/* Two rows of three on a phone so Delete never wraps onto its own line. */}
      <div data-testid="league-actions" className="grid grid-cols-3 gap-2 border-t border-muted px-1.5 py-1.5 sm:flex sm:items-center sm:px-3.5">
        <Button variant="ghost" size="sm" className="max-sm:px-0.5! max-sm:text-[13px]" onClick={() => onAction('edit')} aria-label={`Edit ${league.name}`}>
          <Pencil className="max-md:hidden" aria-hidden="true" />
          Edit
        </Button>
        <Button variant="ghost" size="sm" className="max-sm:px-0.5! max-sm:text-[13px]" onClick={() => onAction('admins')} aria-label={`Manage admins of ${league.name}`}>
          <Users className="max-md:hidden" aria-hidden="true" />
          Admins
        </Button>
        <Button variant="ghost" size="sm" className="max-sm:px-0.5! max-sm:text-[13px]" onClick={() => onAction('owner')} aria-label={`Transfer ownership of ${league.name}`}>
          <UserCog className="max-md:hidden" aria-hidden="true" />
          Transfer
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="max-sm:px-0.5! max-sm:text-[13px]"
          onClick={() => onAction('verify')}
          aria-label={league.historyVerified ? `Remove verification from ${league.name}` : `Verify history of ${league.name}`}
        >
          <BadgeCheck className="max-md:hidden" aria-hidden="true" />
          {league.historyVerified ? 'Unverify' : 'Verify'}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="max-sm:px-0.5! max-sm:text-[13px]"
          disabled={!owner}
          onClick={() => owner && onCoverage(owner)}
          aria-label={`Change coverage for the owner of ${league.name}`}
        >
          <Gift className="max-md:hidden" aria-hidden="true" />
          Coverage
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive hover:bg-destructive/10 hover:text-destructive max-sm:px-0.5! max-sm:text-[13px] sm:ml-auto"
          onClick={() => onAction('delete')}
          aria-label={`Delete ${league.name}`}
        >
          <Trash2 className="max-md:hidden" aria-hidden="true" />
          Delete
        </Button>
      </div>
    </li>
  );
}

function Fact({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-0.5', className)}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 font-medium">{children}</dd>
    </div>
  );
}
