import type { PracticeFetch } from '@/lib/hooks/use-practice';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { PRACTICE_MODES, type PracticeStats, type PracticeStatsMode } from '@/lib/types/practice';
import { count } from '@/lib/utils/practice-summary';
import { modeName } from './history';

function AccuracyTable({ stats }: { stats: PracticeStats }) {
  const { overall, distances } = stats;
  return (
    <div className="rounded-2xl border bg-card px-3 py-4 sm:px-5">
      <h2 className="mb-3 font-semibold">Accuracy by distance</h2>
      <table className="w-full text-right text-sm tabular-nums">
        <caption className="sr-only">Makes, attempts and accuracy by distance</caption>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="text-left">Distance</th>
            <th scope="col">Made</th>
            <th scope="col">Rate</th>
          </tr>
        </thead>
        <tbody>
          {[{ ...overall, distanceFt: null }, ...distances].map(row => (
            <tr key={row.distanceFt ?? 'total'} className="border-b last:border-b-0 first:font-bold">
              <th scope="row" className="py-3 text-left">{row.distanceFt ? row.distanceFt + ' ft' : 'Overall'}</th>
              <td>{row.makes}/{row.attempts}</td>
              <td>{row.accuracy?.toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PracticeStatsView({ mode, onChange, practiceFetch }: {
  practiceFetch: PracticeFetch;
  mode: PracticeStatsMode;
  onChange: (mode: PracticeStatsMode) => void;
}) {
  const [stats, setStats] = useState<PracticeStats>();
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setStats(undefined);
    setError(false);
    async function load() {
      try {
        const response = await practiceFetch('/api/practice/stats?mode=' + mode, { signal, cache: 'no-store' });
        if (!response.ok) throw response;
        const result: PracticeStats = await response.json();
        if (!signal.aborted) setStats(result);
      } catch {
        if (!signal.aborted) setError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [mode, reload, practiceFetch]);

  return (
    <div className="space-y-4">
      <label className="block text-sm font-semibold">Mode
        <select value={mode} className="mt-1 h-11 w-full rounded-lg border bg-control px-2"
          onChange={e => onChange(e.target.value as PracticeStatsMode)}>
          {PRACTICE_MODES.map(value => <option key={value} value={value}>{modeName[value]}</option>)}
          <option value="all">All modes</option>
        </select>
      </label>
      {error ? (
        <div role="alert">Could not load stats. <Button onClick={() => setReload(value => value + 1)}>Retry</Button></div>
      ) : !stats ? <p role="status">Loading stats…</p> : !stats.overall.attempts ? (
        <p role="status">No completed sessions for this mode.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground" role="status">
            {stats.overall.sessions} {stats.overall.sessions === 1 ? 'session' : 'sessions'} · {stats.overall.attempts} attempts
          </p>
          <AccuracyTable stats={stats} />
          {!!stats.bests.length && (
            <section className="space-y-2 rounded-2xl border bg-card p-4">
              <h2 className="font-semibold">Personal bests</h2>
              {stats.bests.map(best => (
                <p className="flex justify-between text-sm" key={best.mode + best.rulesVersion}>
                  {modeName[best.mode]} · Rules v{best.rulesVersion}
                  <strong>{count(best.gamePoints, 'pt')}</strong>
                </p>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
