import type { PracticeFetch } from '@/lib/hooks/use-practice';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { PRACTICE_MODES, type PracticeAccuracy, type PracticeStats, type PracticeStatsFilter } from '@/lib/types/practice';
import { count } from '@/lib/utils/practice-summary';
import { modeName } from './history';

function Comparison({ row }: { row: PracticeAccuracy }) {
  if (row.change === null || !row.previous) return <span aria-label="No comparison">—</span>;
  const points = Number(row.change.toFixed(1));
  return (
    <>
      <span className={points > 0 ? 'text-success' : undefined}>
        {points > 0 && '+'}{points.toFixed(1)} pp
      </span>
      <span className="block text-xs text-muted-foreground">vs {row.previous.makes}/{row.previous.attempts}</span>
    </>
  );
}

function AccuracyTable({ stats, compare }: { stats: PracticeStats; compare: boolean }) {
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
            {compare && <th scope="col">Change</th>}
          </tr>
        </thead>
        <tbody>
          {[{ ...overall, distanceFt: null }, ...distances].map(row => (
            <tr key={row.distanceFt ?? 'total'} className="border-b last:border-b-0 first:font-bold">
              <th scope="row" className="py-3 text-left">{row.distanceFt ? row.distanceFt + ' ft' : 'Overall'}</th>
              <td>{row.makes}/{row.attempts}</td>
              <td>{row.accuracy?.toFixed(1)}%</td>
              {compare && <td><Comparison row={row} /></td>}
            </tr>
          ))}
        </tbody>
      </table>
      {compare && (
        <p className="mt-2 text-xs text-muted-foreground">
          Change in percentage points (pp) compared with the previous 30 days. A dash means no earlier attempts.
        </p>
      )}
    </div>
  );
}

export function PracticeStatsView({ filter, onChange, practiceFetch }: {
  practiceFetch: PracticeFetch;
  filter: PracticeStatsFilter;
  onChange: (filter: PracticeStatsFilter) => void;
}) {
  const [stats, setStats] = useState<PracticeStats>();
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const { mode, period } = filter;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setStats(undefined);
    setError(false);
    async function load() {
      try {
        const response = await practiceFetch('/api/practice/stats?' + new URLSearchParams({ mode, period }), { signal, cache: 'no-store' });
        if (!response.ok) throw response;
        const result: PracticeStats = await response.json();
        if (!signal.aborted) setStats(result);
      } catch {
        if (!signal.aborted) setError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [mode, period, reload, practiceFetch]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 text-sm font-semibold">
        <label>Mode
          <select value={mode} className="mt-1 h-11 w-full rounded-lg border bg-control px-2"
            onChange={e => onChange({ ...filter, mode: e.target.value as PracticeStatsFilter['mode'] })}>
            {PRACTICE_MODES.map(value => <option key={value} value={value}>{modeName[value]}</option>)}
            <option value="all">All modes</option>
          </select>
        </label>
        <label>Period
          <select value={period} className="mt-1 h-11 w-full rounded-lg border bg-control px-2"
            onChange={e => onChange({ ...filter, period: e.target.value as PracticeStatsFilter['period'] })}>
            <option value="30d">Last 30 days</option>
            <option value="all">All time</option>
          </select>
        </label>
      </div>
      {error ? (
        <div role="alert">Could not load stats. <Button onClick={() => setReload(value => value + 1)}>Retry</Button></div>
      ) : !stats ? <p role="status">Loading stats…</p> : !stats.overall.attempts ? (
        <p role="status">No completed sessions for this mode and period.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground" role="status">
            {stats.overall.sessions} {stats.overall.sessions === 1 ? 'session' : 'sessions'} · {stats.overall.attempts} attempts
          </p>
          <AccuracyTable stats={stats} compare={period === '30d'} />
          {!!stats.bests.length && (
            <section className="space-y-2 rounded-2xl border bg-card p-4">
              <h2 className="font-semibold">Personal bests for this period</h2>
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
