import { and, countDistinct, eq, inArray, isNotNull, lt, sql, sum } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { practice_sessions as sessions, practice_sets as sets } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import type { PracticeStats, PracticeStatsMode } from '@/lib/types/practice';

function completed(ownerId: string, mode: PracticeStatsMode) {
  return and(
    eq(sessions.owner_id, ownerId), isNotNull(sessions.finished_at),
    mode === 'all' ? undefined : eq(sessions.mode, mode),
  );
}

export async function aggregatePractice(ex: Executor, ownerId: string, mode: PracticeStatsMode) {
  return ex.select({
    distanceFt: sql<number | null>`${sets.distance_ft}`,
    sessions: countDistinct(sessions.id),
    makes: sql`coalesce(sum(${sets.makes}), 0)`.mapWith(Number),
    attempts: sql`coalesce(sum(${sets.attempts}), 0)`.mapWith(Number),
  }).from(sessions).innerJoin(sets, eq(sets.session_id, sessions.id))
    .where(completed(ownerId, mode))
    .groupBy(sql`grouping sets ((), (${sets.distance_ft}))`)
    .orderBy(sql`${sets.distance_ft} nulls first`);
}

export async function bestScores(ex: Executor, ownerId: string, mode: PracticeStatsMode): Promise<PracticeStats['bests']> {
  return ex.select({
    mode: sql<'ladder' | 'pressure_18'>`${sessions.mode}`,
    rulesVersion: sessions.rules_version,
    gamePoints: sql<number>`max(${sessions.game_points})`,
  }).from(sessions)
    .where(and(completed(ownerId, mode), isNotNull(sessions.game_points)))
    .groupBy(sessions.mode, sessions.rules_version)
    .orderBy(sessions.mode, sessions.rules_version);
}

export async function aggregateUsual(ex: Executor, ownerId: string, id: string) {
  const target = alias(sessions, 'target');
  const used = ex.select({ distance: sets.distance_ft }).from(sets).where(eq(sets.session_id, id));

  // Keep the owned session even when it has no matching history.
  return ex.select({
    finishedAt: target.finished_at,
    distanceFt: sets.distance_ft,
    attempts: sum(sets.attempts).mapWith(Number),
    makes: sum(sets.makes).mapWith(Number),
  }).from(target)
    .leftJoin(sessions, and(
      eq(sessions.owner_id, target.owner_id), eq(sessions.mode, target.mode),
      sql`${sessions.finished_at} >= ${target.finished_at} - interval '720 hours'`,
      lt(sessions.finished_at, target.finished_at),
    ))
    .leftJoin(sets, and(eq(sets.session_id, sessions.id), inArray(sets.distance_ft, used)))
    .where(and(eq(target.id, id), eq(target.owner_id, ownerId)))
    .groupBy(target.finished_at, sets.distance_ft)
    .orderBy(sets.distance_ft);
}
