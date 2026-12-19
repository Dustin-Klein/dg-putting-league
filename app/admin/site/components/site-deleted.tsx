'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Loader2, RefreshCw } from 'lucide-react';
import type { DeletedItem } from '@/lib/types/site-admin';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/status-badge';
import { errorMessage, formatTimestamp, siteAdminFetch } from './site-admin-api';
import { plural, useAccessRecheck } from './oversight-shared';
import { TargetValue } from './target-value';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; items: DeletedItem[]; refreshError?: string }
  | { kind: 'error'; message: string }
  | { kind: 'leaving' };

const KINDS = {
  event: { label: 'Event', path: '/admin/event' },
  league: { label: 'League', path: '/admin/leagues' },
};

export function SiteDeleted() {
  const recheck = useAccessRecheck();
  const [state, setState] = useState<State>({ kind: 'loading' });
  // Only the latest load may update the list.
  const generation = useRef(0);

  const load = useCallback(async () => {
    const run = ++generation.current;
    try {
      const { items } = await siteAdminFetch<{ items: DeletedItem[] }>('/api/site-admin/deleted');
      if (run === generation.current) setState({ kind: 'ready', items });
    } catch (error) {
      if (run !== generation.current) return;
      if (await recheck(error)) {
        generation.current += 1;
        setState({ kind: 'leaving' });
        return;
      }
      if (run !== generation.current) return;
      const message = errorMessage(error);
      setState((prev) => (prev.kind === 'ready' ? { ...prev, refreshError: message } : { kind: 'error', message }));
    }
  }, [recheck]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.kind === 'leaving') return null;

  if (state.kind === 'loading') {
    return (
      <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Loading deleted items…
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

  const { items } = state;

  return (
    <section aria-labelledby="site-deleted-heading" className="flex flex-col gap-3">
      {state.refreshError && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          Couldn&apos;t refresh: {state.refreshError}
        </p>
      )}

      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <h2 id="site-deleted-heading" className="text-xl font-bold">
            Deleted items
          </h2>
          <p role="status" className="text-sm text-muted-foreground">
            {plural(items.length, 'item')}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border-[1.5px] border-dashed border-input px-[18px] py-4 text-[15px] font-bold">
          Nothing has been deleted
        </div>
      ) : (
        <ol aria-labelledby="site-deleted-heading" className="m-0 flex list-none flex-col gap-3 p-0">
          {items.map((item) => (
            <DeletedRow key={`${item.kind}-${item.targetId}`} item={item} />
          ))}
        </ol>
      )}
    </section>
  );
}

function DeletedRow({ item }: { item: DeletedItem }) {
  const kind = KINDS[item.kind];
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[14px] border bg-card px-4 py-4 sm:px-[22px]">
      <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone="outline">{kind.label}</StatusBadge>
          {item.restored && <StatusBadge tone="success">Restored</StatusBadge>}
        </div>
        <div className="text-lg font-bold">
          <TargetValue label={item.label} id={item.targetId} idLabel={`${kind.label.toLowerCase()} ID`} />
        </div>
        <p className="text-sm text-muted-foreground">
          Deleted <time dateTime={item.deletedAt}>{formatTimestamp(item.deletedAt)}</time> by{' '}
          <span className="break-words">{item.deletedBy ?? 'Unknown account'}</span>
        </p>
      </div>
      {item.restored && (
        <Button variant="outline" asChild>
          <Link href={`${kind.path}/${item.targetId}`} prefetch={false} aria-label={`Open ${item.label}`}>
            Open
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      )}
    </li>
  );
}
