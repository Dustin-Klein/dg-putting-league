import { and, eq, isNull, sql } from 'drizzle-orm';
import { toIsoTimestamp } from '@/lib/db/mappers';
import { practice_sessions as sessions, practice_sets as sets } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import type { PracticeMode, PracticeSession } from '@/lib/types/practice';

// Only these four columns have INSERT grants. Both a repeated request id and
// the unique draft index can conflict, so read the owned result after this.
export async function insertDraft(ex: Executor, ownerId: string, id: string, mode: PracticeMode, version: number) {
  await ex.execute(sql`insert into ${sessions} (id, owner_id, mode, rules_version)
    values (${id}, ${ownerId}, ${mode}, ${version}) on conflict do nothing`);
}

/** Without an id, load the only draft. One snapshot keeps the sets and revision in sync. */
export async function findSession(ex: Executor, ownerId: string, id?: string): Promise<PracticeSession | null> {
  const rows = await ex.select({
    id: sessions.id, mode: sessions.mode, rulesVersion: sessions.rules_version, revision: sessions.revision,
    startedAt: sessions.started_at, finishedAt: sessions.finished_at, gamePoints: sessions.game_points,
    set: { distanceFt: sets.distance_ft, attempts: sets.attempts, makes: sets.makes },
  }).from(sessions)
    .leftJoin(sets, eq(sets.session_id, sessions.id))
    .where(and(eq(sessions.owner_id, ownerId), id === undefined ? isNull(sessions.finished_at) : eq(sessions.id, id)))
    .orderBy(sets.position);
  if (!rows.length) return null;
  const { id: sessionId, mode, rulesVersion, revision, startedAt, finishedAt, gamePoints } = rows[0];
  return {
    id: sessionId, mode: mode as PracticeMode, rulesVersion, revision, gamePoints,
    startedAt: toIsoTimestamp(startedAt), finishedAt: toIsoTimestamp(finishedAt),
    sets: rows.flatMap(row => row.set ?? []),
  };
}

function ownedSession(ownerId: string, id: string) {
  return and(eq(sessions.owner_id, ownerId), eq(sessions.id, id));
}

export async function lockSession(ex: Executor, ownerId: string, id: string) {
  const [row] = await ex.select({ revision: sessions.revision }).from(sessions)
    .where(ownedSession(ownerId, id)).for('update');
  return row;
}

export async function updateSession(ex: Executor, ownerId: string, id: string, finish: boolean, points: number | null) {
  await ex.update(sessions).set({
    revision: sql`${sessions.revision} + 1`,
    ...(finish && { finished_at: sql`clock_timestamp()`, game_points: points }),
  }).where(ownedSession(ownerId, id));
}

export async function deleteSession(ex: Executor, ownerId: string, id: string) {
  await ex.delete(sessions).where(ownedSession(ownerId, id));
}
