import type { PracticeSet } from '@/lib/types/practice';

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
