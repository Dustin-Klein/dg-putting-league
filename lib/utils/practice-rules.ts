import type { PracticeSession, PracticeSet } from '@/lib/types/practice';

export const FREE_SET_LIMIT = 100;
export const PRACTICE_RULES_VERSION = 1;

export interface GameProgress {
  points: number;
  totalSets: number;
  next: Pick<PracticeSet, 'distanceFt' | 'attempts'> | null;
}

/** Replay the confirmed sets so undo and resume produce exactly the same station. */
export function gameProgress(
  { mode, rulesVersion, sets }: Pick<PracticeSession, 'mode' | 'rulesVersion' | 'sets'>,
): GameProgress | null {
  if (rulesVersion !== 1 || mode === 'free') return null;
  if (mode === 'pressure_18') {
    const rotation = [15, 25, 20];
    return {
      points: sets.reduce((total, set) => total + set.makes, 0),
      totalSets: 18,
      next: sets.length < 18 ? { distanceFt: rotation[sets.length % rotation.length], attempts: 1 } : null,
    };
  }
  let station = 1;
  let points = 0;
  for (const { makes } of sets) {
    points += makes * station;
    if (makes >= 4) station = Math.min(5, station + 1);
    if (makes <= 2) station = Math.max(1, station - 1);
  }
  return {
    points,
    totalSets: 6,
    next: sets.length < 6 ? { distanceFt: 5 + station * 5, attempts: 5 } : null,
  };
}
