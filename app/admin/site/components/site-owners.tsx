'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Gift, Loader2, RefreshCw } from 'lucide-react';
import type { SiteLeagueCoverage, SiteOwnerList, SiteOwnerRow } from '@/lib/types/site-admin';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { StatusBadge } from '@/components/status-badge';
import { FREE_NIGHT_LIMIT, isCoverageCurrent } from '@/lib/utils/coverage';
import { accountEmail, errorMessage, siteAdminFetch } from './site-admin-api';
import { CoverageDialog, coverageLabel } from './coverage-dialog';
import { plural, useAccessRecheck } from './oversight-shared';
import { TargetValue } from './target-value';

type State =
  | { kind: 'loading' }
  | ({ kind: 'ready'; refreshError?: string } & SiteOwnerList)
  | { kind: 'error'; message: string }
  | { kind: 'leaving' };

function matches(owner: SiteOwnerRow, query: string) {
  return [owner.email ?? '', ...owner.leagues.map((league) => league.name)].some((text) => text.toLowerCase().includes(query));
}

export function SiteOwners({ ownerId }: { ownerId?: string }) {
  const recheck = useAccessRecheck();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [filter, setFilter] = useState('');
  // The row as clicked: a refresh must not change what the admin is confirming.
  const [editing, setEditing] = useState<SiteOwnerRow | null>(null);
  // Only the latest load may update the list.
  const generation = useRef(0);
  const shown = useRef(false);
  const { toast } = useToast();

  const leave = useCallback(() => {
    generation.current += 1;
    shown.current = false;
    setState({ kind: 'leaving' });
  }, []);

  const load = useCallback(async () => {
    const run = ++generation.current;
    try {
      const { limitsOn, owners } = await siteAdminFetch<SiteOwnerList>('/api/site-admin/owners');
      if (run !== generation.current) return;
      shown.current = true;
      setState({ kind: 'ready', limitsOn, owners });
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
      if (shown.current) toast({ title: "Couldn't refresh owners", description: message, variant: 'destructive' });
    }
  }, [recheck, leave, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const replaceCoverage = (userId: string, coverage: SiteLeagueCoverage | null) =>
    setState((prev) =>
      prev.kind === 'ready'
        ? { ...prev, owners: prev.owners.map((owner) => (owner.userId === userId ? { ...owner, coverage } : owner)) }
        : prev
    );

  if (state.kind === 'leaving') return null;

  if (state.kind === 'loading') {
    return (
      <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Loading owners…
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

  const { owners } = state;
  const query = filter.trim().toLowerCase();
  const filtered = Boolean(ownerId || query);
  const visible = ownerId
    ? owners.filter((owner) => owner.userId === ownerId)
    : query
      ? owners.filter((owner) => matches(owner, query))
      : owners;

  return (
    <section aria-labelledby="site-owners-heading" className="flex flex-col gap-3">
      {state.refreshError && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          Couldn&apos;t refresh: {state.refreshError}
        </p>
      )}

      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2.5">
        <div className="flex flex-col gap-0.5">
          <h2 id="site-owners-heading" className="text-xl font-bold">
            All owners
          </h2>
          <p id="site-owner-count" role="status" className="text-sm text-muted-foreground">
            {filtered ? `Showing ${visible.length} of ${plural(owners.length, 'owner')}` : plural(owners.length, 'owner')}
          </p>
        </div>
        <div className="flex w-full items-end gap-2 sm:w-auto">
          {ownerId ? (
            <Button variant="outline" asChild>
              <Link href="/admin/site/owners" prefetch={false}>
                Show all owners
              </Link>
            </Button>
          ) : (
            owners.length > 0 && (
              <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:w-[280px]">
                <Label htmlFor="site-owner-filter">Find an owner</Label>
                <Input
                  id="site-owner-filter"
                  type="search"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Email or league name"
                  autoComplete="off"
                  aria-describedby="site-owner-count"
                />
              </div>
            )
          )}
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {!state.limitsOn && (
        <p className="rounded-lg border bg-muted/50 px-3 py-2 text-sm">
          Limits on new nights are off. New nights aren&apos;t being counted, and coverage has no effect until limits are on.
        </p>
      )}

      {ownerId && visible.length === 0 ? (
        <div className="rounded-xl border-[1.5px] border-dashed border-input px-[18px] py-4 text-[15px] font-bold">
          This account no longer owns a league.
        </div>
      ) : owners.length === 0 ? (
        <div className="rounded-xl border-[1.5px] border-dashed border-input px-[18px] py-4 text-[15px] font-bold">
          No account owns a league yet
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-[1.5px] border-dashed border-input px-[18px] py-4">
          <span className="min-w-0 text-[15px] font-bold wrap-anywhere">No owners match &ldquo;{filter.trim()}&rdquo;</span>
          <Button variant="outline" onClick={() => setFilter('')}>
            Clear filter
          </Button>
        </div>
      ) : (
        <ol aria-labelledby="site-owners-heading" className="m-0 flex list-none flex-col gap-3 p-0">
          {visible.map((owner) => (
            <OwnerRow key={owner.userId} owner={owner} onChangeCoverage={() => setEditing(owner)} />
          ))}
        </ol>
      )}

      {editing && (
        <CoverageDialog
          key={editing.userId}
          owner={editing}
          latest={owners.find((owner) => owner.userId === editing.userId)}
          onClose={() => setEditing(null)}
          onDone={load}
          onReload={load}
          onAccessLost={leave}
          onUpdated={(coverage) => replaceCoverage(editing.userId, coverage)}
        />
      )}
    </section>
  );
}

function OwnerRow({ owner, onChangeCoverage }: { owner: SiteOwnerRow; onChangeCoverage: () => void }) {
  const { coverage, leagues, nightsUsed, subscribed, userId } = owner;
  const email = accountEmail(owner);
  const now = new Date();
  const current = coverage !== null && isCoverageCurrent(coverage, now);

  return (
    <li className="flex flex-col gap-3 rounded-[14px] border bg-card px-4 py-4 sm:px-[22px]">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 text-lg font-bold wrap-anywhere">
          {!email && <span>Account without email</span>}
          <TargetValue label={email} id={userId} idLabel="account ID" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {subscribed && <StatusBadge tone="neutral">Subscribed</StatusBadge>}
          <StatusBadge tone={current ? 'neutral' : 'outline'}>{coverageLabel(coverage, now)}</StatusBadge>
          <Button
            variant="outline"
            size="sm"
            onClick={onChangeCoverage}
            aria-label={`Change coverage for ${email ?? `account ${userId}`}`}
          >
            <Gift aria-hidden="true" />
            Change coverage
          </Button>
        </div>
      </div>
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">{leagues.length === 1 ? 'League' : 'Leagues'}</dt>
          <dd className="min-w-0">
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {leagues.map((league) => (
                <li key={league.id} className="wrap-anywhere">
                  <Link href={`/admin/leagues/${league.id}`} prefetch={false} className="font-medium hover:underline">
                    {league.name.trim() || 'Unnamed league'}
                  </Link>
                  {league.city && <span className="text-muted-foreground"> · {league.city}</span>}
                </li>
              ))}
            </ul>
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Free nights</dt>
          <dd className="font-medium">
            {Math.min(nightsUsed, FREE_NIGHT_LIMIT)} of {FREE_NIGHT_LIMIT} used
            {(current || subscribed) && (
              <span className="block font-normal text-muted-foreground">Nights created while covered count too.</span>
            )}
          </dd>
        </div>
      </dl>
    </li>
  );
}
