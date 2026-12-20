import { and, eq, exists, isNotNull, sql } from 'drizzle-orm';
import { active_user_emails, user_emails } from '@/lib/db/auth-schema';
import { toIsoTimestamp } from '@/lib/db/mappers';
import { player_claims as claims, players } from '@/lib/db/schema';
import type { Executor, Tx } from '@/lib/db/tx';
import type { MyPlayerClaim, MyPlayerState, PlayerClaimStatus, SitePlayerClaim } from '@/lib/types/player-claim';

/**
 * Serializes every app write to player claims. Taken after the site lock, and never
 * together with an event, match, lane or handicap lock.
 */
export async function lockPlayerClaims(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('player-claims', 0))`);
}

/** One statement, so the account's claim and `claimed` always come from the same snapshot. */
export async function findMyPlayerState(ex: Executor, userId: string, playerId?: string): Promise<MyPlayerState> {
  const [{ claim, player, claimed }] = await ex.select({
    claim: { id: claims.id, status: sql<PlayerClaimStatus>`${claims.status}`, requestedAt: claims.requested_at },
    player: { id: players.id, player_number: players.player_number, full_name: players.full_name },
    claimed: playerId ? sql<boolean>`${exists(approvedClaim(ex, playerId))}` : sql<null>`null`,
  }).from(sql`(select 1) as viewer`)
    .leftJoin(claims, eq(claims.user_id, userId))
    .leftJoin(players, eq(players.id, claims.player_id));
  return {
    claim: claim && player && { ...claim, requestedAt: toIsoTimestamp(claim.requestedAt), player },
    claimed,
  };
}

export async function findAccountClaim(ex: Executor, userId: string): Promise<MyPlayerClaim | null> {
  return (await findMyPlayerState(ex, userId)).claim;
}

function approvedClaim(ex: Executor, playerId: string) {
  return ex.select({ id: claims.id }).from(claims)
    .where(and(eq(claims.player_id, playerId), eq(claims.status, 'approved')));
}

export async function isPlayerClaimed(ex: Executor, playerId: string) {
  return (await approvedClaim(ex, playerId)).length > 0;
}

export async function insertClaim(ex: Executor, userId: string, playerId: string) {
  // app_server can insert only these columns, so omit even explicit DEFAULTs.
  const [{ id }] = await ex.execute<{ id: string }>(sql`
    insert into ${claims} (user_id, player_id) values (${userId}, ${playerId}) returning id
  `);
  await ex.update(claims).set({ status: 'approved', decided_at: sql`now()` }).where(eq(claims.id, id));
}

export async function deleteAccountClaim(ex: Executor, userId: string, claimId: string) {
  const rows = await ex.delete(claims).where(and(eq(claims.id, claimId), eq(claims.user_id, userId)))
    .returning({ id: claims.id });
  return rows.length > 0;
}

export async function listSitePlayerClaims(ex: Executor): Promise<SitePlayerClaim[]> {
  const rows = await ex.select({
    id: claims.id, userId: claims.user_id, email: user_emails.email,
    accountAvailable: sql<boolean>`${isNotNull(active_user_emails.id)}`,
    status: sql<SitePlayerClaim['status']>`${claims.status}`,
    requestedAt: claims.requested_at, decidedAt: claims.decided_at,
    player: { id: players.id, player_number: players.player_number, full_name: players.full_name, nickname: players.nickname },
  }).from(claims).innerJoin(players, eq(players.id, claims.player_id))
    .leftJoin(user_emails, eq(user_emails.id, claims.user_id))
    .leftJoin(active_user_emails, eq(active_user_emails.id, claims.user_id))
    .where(eq(claims.status, 'approved')).orderBy(claims.requested_at, claims.id);
  return rows.map(row => ({
    ...row, requestedAt: toIsoTimestamp(row.requestedAt),
    decidedAt: row.decidedAt && toIsoTimestamp(row.decidedAt),
  }));
}

export async function deleteApprovedClaim(ex: Executor, id: string) {
  const [row] = await ex.delete(claims).where(and(eq(claims.id, id), eq(claims.status, 'approved')))
    .returning({
      userId: claims.user_id, playerId: claims.player_id,
      playerNumber: sql<number>`(select player_number from public.players where id = player_id)`,
    });
  return row;
}
