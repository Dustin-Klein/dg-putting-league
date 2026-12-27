import type { PracticeFetch } from '@/lib/hooks/use-practice';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import type { PracticeHistoryPage, PracticeSession } from '@/lib/types/practice';
import { SessionSets } from './session-actions';
import { SessionSummary } from './session-summary';

export const modeName = { free: 'Putting practice', ladder: 'Ladder', pressure_18: 'Pressure 18' };
const path = '/api/practice/sessions';

type HistoryProps = {
  practiceFetch: PracticeFetch;
  onRemoved: (id: string) => void;
  onDeleting: (deleting: boolean) => void;
};

export function PracticeHistory({ practiceFetch, onRemoved, onDeleting }: HistoryProps) {
  const [page, setPage] = useState<PracticeHistoryPage>();
  const [detail, setDetail] = useState<PracticeSession>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const flight = useRef<AbortController | null>(null);

  const load = useCallback(async (action: 'list' | 'detail' | 'delete', id?: string, revision?: number) => {
    flight.current?.abort();
    const { signal } = flight.current = new AbortController();
    setBusy(true);
    setError('');
    if (action === 'delete') onDeleting(true);
    try {
      if (action === 'list') {
        const response = await practiceFetch(path + (id ? '?cursor=' + encodeURIComponent(id) : ''), { signal, cache: 'no-store' });
        if (!response.ok) throw response;
        const next: PracticeHistoryPage = await response.json();
        if (!signal.aborted) setPage(prev => id && prev ? { ...next, sessions: prev.sessions.concat(next.sessions) } : next);
        return;
      }
      if (!id) return;
      const url = path + '/' + id;
      if (action === 'delete') {
        // Don't keep a potentially deleted result on the recorder if the user changes tabs offline.
        onRemoved(id);
        const deleted = await practiceFetch(url, {
          signal, method: 'DELETE', body: JSON.stringify({ revision }), headers: { 'Content-Type': 'application/json' },
        }).catch(() => null);
        if (deleted?.status === 401 || deleted?.status === 403) return;
        // A missing response doesn't tell us whether the deletion committed.
        if (!deleted?.ok && deleted?.status !== 404) {
          const check = await practiceFetch(url, { signal, cache: 'no-store' });
          if (check.status !== 404) throw check;
        }
      } else {
        const response = await practiceFetch(url, { signal, cache: 'no-store' });
        if (response.ok) {
          const result: PracticeSession = await response.json();
          if (!signal.aborted) setDetail(result);
          return;
        }
        if (response.status !== 404) throw response;
      }
      if (signal.aborted) return;
      if (action !== 'delete') onRemoved(id);
      setDetail(undefined);
      setPage(undefined);
      const refreshed = await practiceFetch(path, { signal, cache: 'no-store' });
      if (!refreshed.ok) throw refreshed;
      const next: PracticeHistoryPage = await refreshed.json();
      if (!signal.aborted) setPage(next);
    } catch {
      if (!signal.aborted) setError(action === 'delete' ?
        'Could not confirm the latest history. Reload to check before deleting again.' : 'Could not load history.');
    } finally {
      if (!signal.aborted) {
        setBusy(false);
        if (action === 'delete') onDeleting(false);
      }
    }
  }, [onDeleting, onRemoved, practiceFetch]);

  useEffect(() => {
    void load('list');
    return () => flight.current?.abort();
  }, [load]);

  return (
    <div className="space-y-4">
      {detail ? (
        <div className="space-y-3 rounded-2xl border bg-card p-4">
          <h2 className="text-lg font-semibold">{modeName[detail.mode]}</h2>
          <p className="text-sm">{new Date(detail.finishedAt!).toLocaleString()}</p>
          {detail.mode === 'pressure_18' && <p>{detail.gamePoints} points · Rules v{detail.rulesVersion}</p>}
          {detail.mode !== 'pressure_18' ? (
            <SessionSummary practiceFetch={practiceFetch} key={detail.id} session={detail} />
          ) : <SessionSets sets={detail.sets} />}
          <div className="flex justify-between gap-2">
            <Button variant="outline" disabled={busy || !!error} onClick={() => setDetail(undefined)}>Back to history</Button>
            <Dialog>
              <DialogTrigger asChild><Button variant="ghost" disabled={busy || !!error}>Delete</Button></DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Delete session?</DialogTitle>
                  <DialogDescription>This permanently removes its sets and updates your stats.</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
                  <DialogClose asChild>
                    <Button variant="destructive" onClick={() => load('delete', detail.id, detail.revision)}>Delete session</Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      ) : page && (
        <>
          {!page.sessions.length && <p>Finish a session to see it here.</p>}
          <ul className="divide-y rounded-2xl bg-card">
            {page.sessions.map(row => (
              <li key={row.id}>
                <Button variant="ghost" className="h-auto w-full justify-between gap-2 whitespace-normal px-3 py-4 text-left"
                  disabled={busy} onClick={() => load('detail', row.id)}>
                  <span>{modeName[row.mode]}
                    <time dateTime={row.finishedAt} className="block text-xs font-normal text-muted-foreground">
                      {new Date(row.finishedAt).toLocaleString()}
                    </time>
                  </span>
                  <span className="ml-auto text-right tabular-nums">
                    {row.gamePoints !== null && <span className="block">{row.gamePoints} pts</span>}
                    {row.makes}/{row.attempts}
                  </span>
                  <ChevronRight />
                </Button>
              </li>
            ))}
          </ul>
          {page.nextCursor && <Button disabled={busy} variant="outline" onClick={() => load('list', page.nextCursor!)}>Load more</Button>}
        </>
      )}
      {busy && <p role="status">Updating history…</p>}
      {error && <div role="alert">{error} <Button onClick={() => detail ? load('detail', detail.id) : load('list')}>Reload</Button></div>}
    </div>
  );
}
