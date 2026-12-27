import { ChevronDown } from 'lucide-react';
import type { PracticeSession, PracticeSet } from '@/lib/types/practice';
import { summarizeSets } from '@/lib/utils/practice-summary';
import { SessionSets } from './session-actions';

const rate = ({ makes, attempts }: Omit<PracticeSet, 'distanceFt'>) => 100 * makes / attempts;
const count = (total: number, noun: string) => `${total} ${noun}${total === 1 ? '' : 's'}`;

export function SessionSummary({ session: { sets } }: { session: PracticeSession }) {
  const { distances, ...totals } = summarizeSets(sets);
  return (
    <div className="space-y-5 tabular-nums">
      <div className="flex items-end justify-between gap-3 text-sm text-muted-foreground">
        <div>
          <p className="font-score text-6xl leading-none font-bold text-foreground">{Math.round(rate(totals))}%</p>
          <p className="mt-1">{totals.makes} of {totals.attempts} putts made</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-bold text-foreground">{count(sets.length, 'set')}</p>
          <p>{count(distances.length, 'distance')}</p>
        </div>
      </div>
      <section className="space-y-3.5">
        <h3 className="text-sm font-semibold">By distance</h3>
        <ul aria-label="Accuracy by distance" className="space-y-3.5 text-sm">
          {distances.map(row => (
            <li key={row.distanceFt} className="space-y-2">
              <p>
                <strong>{row.distanceFt} ft</strong>{' '}
                <span className="text-muted-foreground">{Math.round(rate(row))}% · {row.makes}/{row.attempts}</span>
              </p>
              <div aria-hidden="true" className="h-3 rounded bg-muted">
                <div className="h-full rounded bg-team-1" style={{ width: `${rate(row)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </section>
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
