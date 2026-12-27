import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { PracticeFetch } from '@/lib/hooks/use-practice';
import type { PracticeSession, PracticeUsual } from '@/lib/types/practice';
import { compareWithUsual, makeRate } from '@/lib/utils/practice-summary';
import { SessionSets } from './session-actions';

type Comparison = ReturnType<typeof compareWithUsual>;

const verdictText = { better: 'Better than usual', about: 'About your usual', below: 'Below your usual' };
const count = (total: number, noun: string) => `${total} ${noun}${total === 1 ? '' : 's'}`;
const percent = (rate: number) => Math.round(rate) + '%';

function changeText(change: number) {
  const points = Math.abs(change).toFixed(1);
  return (points === '0.0' ? '' : change > 0 ? '+' : '−') + points + ' pp';
}

function comparedText({ distances }: { distances: number[] }) {
  if (distances.length > 3) return `From the ${distances.length} distances with earlier results`;
  const last = distances.at(-1);
  return `From ${distances.length > 1 ? distances.slice(0, -1).join(', ') + ' and ' : ''}${last} ft`;
}

function Verdict({ result, overall }: { result: Comparison; overall: NonNullable<Comparison['overall']> }) {
  const partial = overall.attempts < result.attempts;
  return (
    <>
      <p className="font-score text-4xl leading-none font-bold">{verdictText[overall.verdict]}</p>
      <p className="mt-1.5 text-sm text-muted-foreground">
        {partial ?
          `${comparedText(overall)} you made ${percent(overall.rate)}. You usually make ${percent(overall.usual)}.` :
          `You made ${percent(overall.rate)}. From ${overall.distances.length === 1 ? 'this distance' : 'these distances'} you usually make ${percent(overall.usual)}.`}
      </p>
      <div className="mt-5 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
        <div className="space-y-1 rounded-lg bg-muted px-3 py-2.5">
          <p className="font-score text-3xl leading-none font-bold text-foreground">{percent(makeRate(result))}</p>
          <p>{result.makes} of {result.attempts} made</p>
        </div>
        <div className="space-y-1 rounded-lg bg-muted px-3 py-2.5">
          <p className="font-score text-3xl leading-none font-bold text-foreground">{changeText(overall.change)}</p>
          <p>vs previous 30 days</p>
          {partial && <p>{overall.attempts} of {result.attempts} putts compared</p>}
        </div>
      </div>
    </>
  );
}

function DistanceBars({ rows }: { rows: Comparison['distances'] }) {
  const comparable = rows.some(row => row.usual !== null);
  return (
    <section className="space-y-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">By distance</h3>
        {comparable && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span aria-hidden="true" className="h-3.5 w-0.75 rounded-full bg-foreground" />Your previous 30 days
          </p>
        )}
      </div>
      <ul aria-label="Accuracy by distance" className="space-y-3.5 text-sm">
        {rows.map(({ usual, change, ...row }) => (
          <li key={row.distanceFt} className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <p>
                <strong>{row.distanceFt} ft</strong>{' '}
                <span className="text-muted-foreground">{percent(makeRate(row))} · {row.makes}/{row.attempts}</span>
                {usual !== null && <span className="sr-only">, usually {percent(usual)}</span>}
              </p>
              {change !== null ? (
                <strong className={change >= 0.05 ? 'text-success' : undefined}>{changeText(change)}</strong>
              ) : comparable && <span className="text-xs text-muted-foreground">Not enough history</span>}
            </div>
            <div aria-hidden="true" className="relative h-3 rounded bg-muted">
              <div className="h-full rounded bg-team-1" style={{ width: `${makeRate(row)}%` }} />
              {usual !== null && (
                <span className="absolute -inset-y-1 -ml-px w-0.75 rounded-full bg-foreground ring-2 ring-card" style={{ left: `${usual}%` }} />
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SessionSummary({ session: { id, sets }, practiceFetch }: { session: PracticeSession; practiceFetch: PracticeFetch }) {
  const [usual, setUsual] = useState<PracticeUsual | null>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await practiceFetch('/api/practice/sessions/' + id + '/usual', { signal, cache: 'no-store' });
        if (!response.ok) throw response;
        const result: PracticeUsual = await response.json();
        if (!signal.aborted) setUsual(result);
      } catch {
        if (!signal.aborted) setUsual(null);
      }
    }
    void load();
    return () => controller.abort();
  }, [id, practiceFetch]);

  const result = compareWithUsual(sets, usual ?? { distances: [] });
  return (
    <div className="space-y-5 tabular-nums">
      <div role="status">
        {result.overall ? <Verdict result={result} overall={result.overall} /> : (
          <>
            <div className="flex items-end justify-between gap-3 text-sm text-muted-foreground">
              <div>
                <p className="font-score text-6xl leading-none font-bold text-foreground">{percent(makeRate(result))}</p>
                <p className="mt-1">{result.makes} of {result.attempts} putts made</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="font-bold text-foreground">{count(sets.length, 'set')}</p>
                <p>{count(result.distances.length, 'distance')}</p>
              </div>
            </div>
            {!usual && (
              <p className="mt-2 text-sm text-muted-foreground">
                {usual === undefined ? 'Comparing with your usual…' : 'Comparison unavailable.'}
              </p>
            )}
          </>
        )}
      </div>
      <DistanceBars rows={result.distances} />
      <details className="group border-t text-sm">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between font-semibold [&::-webkit-details-marker]:hidden">
          {sets.length === 1 ? '1 set' : `All ${sets.length} sets`}
          <ChevronDown aria-hidden="true" className="size-4.5 group-open:rotate-180" />
        </summary>
        <SessionSets sets={sets} />
      </details>
    </div>
  );
}
