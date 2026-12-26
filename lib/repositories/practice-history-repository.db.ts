import { and, desc, eq, isNotNull, sql, sum } from 'drizzle-orm';
import { practice_sessions as sessions, practice_sets as sets } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import type { PracticeCursor, PracticeMode, PracticeSummary } from '@/lib/types/practice';

export async function listCompleted(
  ex: Executor, ownerId: string, cursor: PracticeCursor | undefined, limit: number,
): Promise<PracticeSummary[]> {
  // Limit before joining so a single page doesn't aggregate a lifetime of sets.
  const page = ex.select().from(sessions).where(and(
    eq(sessions.owner_id, ownerId),
    isNotNull(sessions.finished_at),
    cursor && sql`(${sessions.finished_at}, ${sessions.id}) < (${cursor.finishedAt}::timestamptz, ${cursor.id}::uuid)`,
  )).orderBy(desc(sessions.finished_at), desc(sessions.id)).limit(limit).as('page');

  return ex.select({
    id: page.id, mode: sql<PracticeMode>`${page.mode}`, rulesVersion: page.rules_version,
    revision: page.revision, gamePoints: page.game_points,
    // Keep all six fractional digits for pagination, including after a deletion.
    finishedAt: sql<string>`to_char(${page.finished_at} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
    makes: sum(sets.makes).mapWith(Number), attempts: sum(sets.attempts).mapWith(Number),
  }).from(page).innerJoin(sets, eq(sets.session_id, page.id))
    .groupBy(page.id, page.mode, page.rules_version, page.revision, page.game_points, page.finished_at)
    .orderBy(desc(page.finished_at), desc(page.id));
}
