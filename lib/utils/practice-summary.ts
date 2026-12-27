import type { PracticeSet, PracticeUsual } from '@/lib/types/practice';

export const count = (total: number, noun: string) => `${total} ${noun}${total === 1 ? '' : 's'}`;

/** Totals for the session and for each distance, nearest first. */
export function summarizeSets(sets: PracticeSet[]) {
  const totals = { makes: 0, attempts: 0 };
  const byDistance = new Map<number, PracticeSet>();
  for (const { distanceFt, makes, attempts } of sets) {
    const row = byDistance.get(distanceFt) ?? { distanceFt, makes: 0, attempts: 0 };
    byDistance.set(distanceFt, row);
    for (const sum of [totals, row]) {
      sum.makes += makes;
      sum.attempts += attempts;
    }
  }
  return { ...totals, distances: [...byDistance.values()].sort((a, b) => a.distanceFt - b.distanceFt) };
}

const MIN_USUAL_ATTEMPTS = 10;
const MIN_VERDICT_POINTS = 3;
// Keeps a gap of exactly one putt from missing the threshold through floating point error.
const TOLERANCE = 1e-9;

export const makeRate = ({ makes, attempts }: Pick<PracticeSet, 'makes' | 'attempts'>) => 100 * makes / attempts;

/** Rates are percentages and changes are percentage points, both unrounded. */
export function compareWithUsual(sets: PracticeSet[], usual: PracticeUsual) {
  const { distances, ...totals } = summarizeSets(sets);
  const rows = distances.map(row => {
    const earlier = usual.distances.find(({ distanceFt }) => distanceFt === row.distanceFt);
    const usualRate = earlier && earlier.attempts >= MIN_USUAL_ATTEMPTS ? makeRate(earlier) : null;
    return { ...row, usual: usualRate, change: usualRate === null ? null : makeRate(row) - usualRate };
  });
  const compared = { makes: 0, attempts: 0, usualMakes: 0, distances: [] as number[] };
  for (const row of rows) {
    if (row.usual === null) continue;
    compared.makes += row.makes;
    compared.attempts += row.attempts;
    compared.usualMakes += row.attempts * row.usual / 100;
    compared.distances.push(row.distanceFt);
  }
  const result = { ...totals, distances: rows };
  if (!compared.attempts || compared.attempts * 2 < totals.attempts) return { ...result, overall: null };

  const rate = makeRate(compared);
  const usualRate = 100 * compared.usualMakes / compared.attempts;
  const change = rate - usualRate;
  const threshold = Math.max(MIN_VERDICT_POINTS, 100 / compared.attempts) - TOLERANCE;
  const verdict = Math.abs(change) < threshold ? 'about' as const : change > 0 ? 'better' as const : 'below' as const;
  return {
    ...result,
    overall: { verdict, rate, usual: usualRate, change, attempts: compared.attempts, distances: compared.distances },
  };
}
