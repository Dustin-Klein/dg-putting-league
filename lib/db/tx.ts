import 'server-only';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from './client';
import { bracket_match } from './schema';

export type { Db } from './client';
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** Repositories take an Executor so they work inside or outside a transaction. */
export type Executor = Db | Tx;

/**
 * Run `fn` in one database transaction. Services own transactions; repositories never
 * open their own. Throwing inside `fn` rolls everything back. Given a transaction
 * instead of the Db, it runs `fn` in a savepoint (integration tests rely on this).
 *
 * Lock order (prevents deadlocks): event advisory lock (several events: ascending
 * event id, see lockEvents) → event row (FOR SHARE / FOR UPDATE) → match rows
 * (ascending id) → lane rows (ascending id) → entry rows (event_players, FOR NO KEY
 * UPDATE, ascending id) → league handicap lock → league owner advisory lock →
 * owner plan lock (always last).
 */
export function withTransaction<T>(
  ex: Executor,
  fn: (tx: Tx) => Promise<T>,
  opts?: { isolationLevel?: 'read committed' | 'repeatable read' | 'serializable'; accessMode?: 'read only' | 'read write' }
): Promise<T> {
  if ('rollback' in ex) {
    return ex.transaction(fn);
  }
  return ex.transaction(fn, opts);
}

/**
 * Serialize bracket-structure and lane mutations for one event until the transaction
 * ends. Transaction-scoped, so it's safe behind a transaction-mode pooler.
 */
export async function lockEvent(tx: Tx, eventId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'event:' + eventId}, 0))`);
}

/** Take the event lock only if it is free right now; never waits, so it can't deadlock. */
export async function tryLockEvent(tx: Tx, eventId: string): Promise<boolean> {
  const [row] = await tx.execute<{ locked: boolean }>(
    sql`select pg_try_advisory_xact_lock(hashtextextended(${'event:' + eventId}, 0)) as locked`
  );
  return row?.locked === true;
}

/**
 * Take the event lock for several events (e.g. a parent and its linked events) in
 * ascending event-id order. Only a total order on the lock key is deadlock-safe:
 * "parent before child" is not, since a child's id can sort below its parent's.
 */
export async function lockEvents(tx: Tx, eventIds: readonly string[]): Promise<void> {
  for (const eventId of [...new Set(eventIds)].sort()) {
    await lockEvent(tx, eventId);
  }
}

/**
 * Serialize every writer of a league's handicap state (zone periods, evaluations,
 * handicap settings and zone ladder) until the transaction ends. A key that can't be
 * deleted: `FOR UPDATE` on the open period doesn't work, because the row it targets
 * is the one being replaced (a waiter re-checks `ended_at IS NULL`, finds it false and
 * gets no row at all). Taken after any event lock the caller needs, never before one.
 */
export async function lockLeagueHandicap(tx: Tx, leagueId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'handicap:' + leagueId.toLowerCase()}, 0))`);
}

export async function lockLeagueOwner(tx: Tx, leagueId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'league-owner:' + leagueId.toLowerCase()}, 0))`);
}

export async function lockOwnerPlan(tx: Tx, ownerId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'owner-plan:' + ownerId.toLowerCase()}, 0))`);
}

export type LockedMatch = typeof bracket_match.$inferSelect;

/**
 * Lock a match row (`SELECT … FOR UPDATE`) and return it, or null when the match
 * doesn't exist or belongs to another event.
 */
export async function lockMatch(
  tx: Tx,
  matchId: number,
  eventId: string
): Promise<LockedMatch | null> {
  const rows = await tx
    .select()
    .from(bracket_match)
    .where(and(eq(bracket_match.id, matchId), eq(bracket_match.event_id, eventId)))
    .for('update');
  return rows[0] ?? null;
}

/**
 * Lock several match rows in ascending id order (one statement) and return them by id.
 * Matches outside the event are left out.
 */
export async function lockMatches(
  tx: Tx,
  matchIds: readonly number[],
  eventId: string
): Promise<Map<number, LockedMatch>> {
  if (matchIds.length === 0) return new Map();
  const rows = await tx
    .select()
    .from(bracket_match)
    .where(and(inArray(bracket_match.id, [...matchIds]), eq(bracket_match.event_id, eventId)))
    .orderBy(asc(bracket_match.id))
    .for('update');
  return new Map(rows.map((row) => [row.id, row]));
}
