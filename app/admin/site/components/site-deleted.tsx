'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Loader2, RefreshCw, RotateCcw, X } from 'lucide-react';
import type { Restored } from '@/lib/types/deletion-copy';
import type { DeletedItem } from '@/lib/types/site-admin';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/status-badge';
import { errorMessage, formatTimestamp, siteAdminFetch } from './site-admin-api';
import { plural, useAccessRecheck } from './oversight-shared';
import { RestoreDialog } from './restore-dialog';
import { KeepDates, TargetValue } from './target-value';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; items: DeletedItem[]; refreshError?: string }
  | { kind: 'error'; message: string }
  | { kind: 'leaving' };

const KINDS = {
  event: { label: 'Event', path: '/admin/event', action: 'View' },
  league: { label: 'League', path: '/admin/leagues', action: 'Manage' },
};

export function SiteDeleted() {
  const recheck = useAccessRecheck();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [target, setTarget] = useState<DeletedItem | null>(null);
  const [notices, setNotices] = useState<Restored[]>([]);
  const latestNotice = useRef<HTMLDivElement>(null);
  const focusNotice = useRef(false);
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

  // The reload removes the focused Restore button, so move focus to the notice once the list has settled.
  useEffect(() => {
    if (!focusNotice.current) return;
    focusNotice.current = false;
    latestNotice.current?.focus();
  }, [state]);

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

      {notices.map((notice, i) => (
        <RestoredNotice
          key={notice.targetId}
          ref={i === 0 ? latestNotice : undefined}
          restored={notice}
          onDismiss={() => setNotices((prev) => prev.filter((n) => n.targetId !== notice.targetId))}
        />
      ))}

      {items.length === 0 ? (
        <div className="rounded-xl border-[1.5px] border-dashed border-input px-[18px] py-4 text-[15px] font-bold">
          Nothing has been deleted
        </div>
      ) : (
        <ol aria-labelledby="site-deleted-heading" className="m-0 flex list-none flex-col gap-3 p-0">
          {items.map((item) => (
            <DeletedRow key={`${item.kind}-${item.targetId}`} item={item} onRestore={() => setTarget(item)} />
          ))}
        </ol>
      )}

      {target && (
        <RestoreDialog
          key={target.id}
          item={target}
          items={items}
          onRestored={(restored) => setNotices((prev) => [restored, ...prev.filter((n) => n.targetId !== restored.targetId)])}
          onClose={() => setTarget(null)}
          onDone={() => {
            focusNotice.current = true;
            void load();
          }}
          onReload={() => void load()}
          onAccessLost={() => {
            generation.current += 1;
            setState({ kind: 'leaving' });
          }}
        />
      )}
    </section>
  );
}

function RestoredNotice({
  restored,
  onDismiss,
  ref,
}: {
  restored: Restored;
  onDismiss: () => void;
  ref?: React.Ref<HTMLDivElement>;
}) {
  const { kind, targetId, label, ownerless, adminsSkipped, lendLanes } = restored;
  const heading = `site-restored-${targetId}`;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-labelledby={heading}
      className="flex items-start gap-3 rounded-[14px] border border-success/45 bg-success/10 px-4 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <p id={heading} className="font-bold wrap-anywhere">
          {KINDS[kind].label} restored: <KeepDates text={label} />
        </p>
        {(ownerless || adminsSkipped > 0 || lendLanes) && (
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm">
            {ownerless && (
              <li>
                This league has no owner. Set one in{' '}
                <Link href="/admin/site/leagues" prefetch={false} className="font-semibold underline underline-offset-2">
                  Leagues
                </Link>
                .
              </li>
            )}
            {adminsSkipped > 0 && (
              <li>
                {plural(adminsSkipped, 'admin')} {adminsSkipped === 1 ? "wasn't" : "weren't"} added back because{' '}
                {adminsSkipped === 1 ? 'the account is' : 'their accounts are'} gone.
              </li>
            )}
            {lendLanes && <li>Lanes lent to the second chance weren&apos;t restored. Lend them again from the main event.</li>}
          </ul>
        )}
        <Button variant="outline" size="sm" asChild>
          <Link href={`${KINDS[kind].path}/${targetId}`} prefetch={false} aria-label={`${KINDS[kind].action} ${kind} ${label}`}>
            {KINDS[kind].action}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
      <Button variant="ghost" size="icon" className="-mt-2 -mr-2 shrink-0" onClick={onDismiss} aria-label={`Dismiss notice for ${label}`}>
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}

function DeletedRow({ item, onRestore }: { item: DeletedItem; onRestore: () => void }) {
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
      {item.restored ? (
        <Button variant="outline" asChild>
          <Link href={`${kind.path}/${item.targetId}`} prefetch={false} aria-label={`${kind.action} ${item.kind} ${item.label}`}>
            {kind.action}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      ) : (
        <Button variant="outline" onClick={onRestore} aria-label={`Restore ${item.label}`}>
          <RotateCcw aria-hidden="true" />
          Restore
        </Button>
      )}
    </li>
  );
}
