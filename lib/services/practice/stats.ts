import 'server-only';
import { withTransaction } from '@/lib/db/tx';
import { aggregatePractice, bestScores } from '@/lib/repositories/practice-stats-repository.db';
import type { PracticeStats, PracticeStatsMode, PracticeTotals } from '@/lib/types/practice';
import { practiceAccount } from './account';

function totals({ sessions, makes, attempts }: Omit<PracticeTotals, 'accuracy'>): PracticeTotals {
  return { sessions, makes, attempts, accuracy: attempts ? 100 * makes / attempts : null };
}

export async function practiceStats(mode: PracticeStatsMode): Promise<PracticeStats> {
  const { pg, ownerId } = await practiceAccount();
  return withTransaction(pg, async tx => {
    // The empty grouping set always produces the first row, even without sessions.
    const [overall, ...distances] = await aggregatePractice(tx, ownerId, mode);
    return {
      overall: totals(overall),
      distances: distances.flatMap(row =>
        row.distanceFt === null ? [] : [{ distanceFt: row.distanceFt, ...totals(row) }]),
      bests: mode === 'free' ? [] : await bestScores(tx, ownerId, mode),
    };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}
