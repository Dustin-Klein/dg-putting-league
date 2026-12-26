import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { practice_sessions as sessions, practice_sets as sets } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import type { PracticeStats, PracticeStatsFilter } from '@/lib/types/practice';

// now() is constant in the service transaction. Use hours to avoid DST shifts.
const current = sql`${sessions.finished_at} >= now() - interval '720 hours'`;

function completed(ownerId: string, filter: PracticeStatsFilter) {
  return and(
    eq(sessions.owner_id, ownerId), isNotNull(sessions.finished_at),
    sql`${sessions.finished_at} < now()`,
    filter.mode === 'all' ? undefined : eq(sessions.mode, filter.mode),
  );
}

export async function aggregatePractice(ex: Executor, ownerId: string, filter: PracticeStatsFilter) {
  const recent = filter.period === '30d';
  const selected = recent ? current : sql`true`;
  return ex.select({
    distanceFt: sql<number | null>`${sets.distance_ft}`,
    sessions: sql`count(distinct ${sessions.id}) filter (where ${selected})`.mapWith(Number),
    makes: sql`coalesce(sum(${sets.makes}) filter (where ${selected}), 0)`.mapWith(Number),
    attempts: sql`coalesce(sum(${sets.attempts}) filter (where ${selected}), 0)`.mapWith(Number),
    previousSessions: sql`count(distinct ${sessions.id}) filter (where not (${selected}))`.mapWith(Number),
    previousMakes: sql`coalesce(sum(${sets.makes}) filter (where not (${selected})), 0)`.mapWith(Number),
    previousAttempts: sql`coalesce(sum(${sets.attempts}) filter (where not (${selected})), 0)`.mapWith(Number),
  }).from(sessions).innerJoin(sets, eq(sets.session_id, sessions.id))
    .where(and(completed(ownerId, filter),
      recent ? sql`${sessions.finished_at} >= now() - interval '1440 hours'` : undefined))
    .groupBy(sql`grouping sets ((), (${sets.distance_ft}))`)
    .orderBy(sql`${sets.distance_ft} nulls first`);
}

export async function bestScores(ex: Executor, ownerId: string, filter: PracticeStatsFilter): Promise<PracticeStats['bests']> {
  return ex.select({
    mode: sql<'ladder' | 'pressure_18'>`${sessions.mode}`,
    rulesVersion: sessions.rules_version,
    gamePoints: sql<number>`max(${sessions.game_points})`,
  }).from(sessions)
    .where(and(completed(ownerId, filter), isNotNull(sessions.game_points),
      filter.period === '30d' ? current : undefined))
    .groupBy(sessions.mode, sessions.rules_version)
    .orderBy(sessions.mode, sessions.rules_version);
}
