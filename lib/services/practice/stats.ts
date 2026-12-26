import 'server-only';
import { withTransaction } from '@/lib/db/tx';
import { aggregatePractice, bestScores } from '@/lib/repositories/practice-stats-repository.db';
import type { PracticeAccuracy, PracticeStats, PracticeStatsFilter, PracticeTotals } from '@/lib/types/practice';
import { practiceAccount } from './account';

type Counts = Awaited<ReturnType<typeof aggregatePractice>>[number];

function totals(sessions: number, makes: number, attempts: number): PracticeTotals {
  return { sessions, makes, attempts, accuracy: attempts ? 100 * makes / attempts : null };
}

function accuracy(row: Counts, period: PracticeStatsFilter['period']): PracticeAccuracy {
  const selected = totals(row.sessions, row.makes, row.attempts);
  const previous = period === '30d'
    ? totals(row.previousSessions, row.previousMakes, row.previousAttempts)
    : null;
  const change = previous?.accuracy != null && selected.accuracy !== null
    ? selected.accuracy - previous.accuracy
    : null;
  return { ...selected, previous, change };
}

export async function practiceStats(filter: PracticeStatsFilter): Promise<PracticeStats> {
  const { pg, ownerId } = await practiceAccount();
  return withTransaction(pg, async tx => {
    // The empty grouping set always produces the first row, even without workouts.
    const [overall, ...distances] = await aggregatePractice(tx, ownerId, filter);
    return {
      overall: accuracy(overall, filter.period),
      distances: distances.flatMap(row => row.distanceFt === null || !row.attempts
        ? [] : [{ distanceFt: row.distanceFt, ...accuracy(row, filter.period) }]),
      bests: filter.mode === 'free' ? [] : await bestScores(tx, ownerId, filter),
    };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}
