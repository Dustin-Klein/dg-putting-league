import { and, eq, exists, isNotNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { active_user_emails, user_emails } from '@/lib/db/auth-schema';
import { toIsoTimestamp } from '@/lib/db/mappers';
import { player_claim_reports as reports, player_claims as claims, players } from '@/lib/db/schema';
import type { Executor, Tx } from '@/lib/db/tx';
import type { MyPlayerClaim, MyPlayerState, SitePlayerClaim } from '@/lib/types/player-claim';

/**
 * Serializes every app write to player claims and reports. Taken after the site lock, and never
 * together with an event, match, lane or handicap lock.
 */
export async function lockPlayerClaims(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('player-claims', 0))`);
}

const reportedPlayer = alias(players, 'reported_player');

/** One statement, so the claim, the report and `claimed` always come from the same snapshot. */
export async function findMyPlayerState(ex: Executor, userId: string, playerId?: string): Promise<MyPlayerState> {
  const [{ claim, player, claimed, report, reported }] = await ex.select({
    claim: { id: claims.id, claimedAt: claims.claimed_at },
    player: { id: players.id, player_number: players.player_number, full_name: players.full_name },
    claimed: playerId ? sql<boolean>`${exists(playerClaim(ex, playerId))}` : sql<null>`null`,
    report: { id: reports.id, dismissedAt: reports.dismissed_at },
    reported: {
      id: reportedPlayer.id, player_number: reportedPlayer.player_number, full_name: reportedPlayer.full_name,
    },
  }).from(sql`(select 1) as viewer`)
    .leftJoin(claims, eq(claims.user_id, userId))
    .leftJoin(players, eq(players.id, claims.player_id))
    .leftJoin(reports, eq(reports.reporter_id, userId))
    .leftJoin(reportedPlayer, eq(reportedPlayer.id, reports.player_id));
  return {
    claim: claim && player && { ...claim, claimedAt: toIsoTimestamp(claim.claimedAt), player },
    claimed,
    report: report && reported && {
      id: report.id, status: report.dismissedAt ? 'dismissed' : 'open', player: reported,
    },
  };
}

export async function findAccountClaim(ex: Executor, userId: string): Promise<MyPlayerClaim | null> {
  return (await findMyPlayerState(ex, userId)).claim;
}

function playerClaim(ex: Executor, playerId: string) {
  return ex.select({ id: claims.id }).from(claims).where(eq(claims.player_id, playerId));
}

export async function insertClaim(ex: Executor, userId: string, playerId: string) {
  // app_server can insert only these columns, so omit even explicit DEFAULTs.
  await ex.execute(sql`insert into ${claims} (user_id, player_id) values (${userId}, ${playerId})`);
}

export async function deleteAccountClaim(ex: Executor, userId: string, claimId: string) {
  const rows = await ex.delete(claims).where(and(eq(claims.id, claimId), eq(claims.user_id, userId)))
    .returning({ id: claims.id });
  return rows.length > 0;
}

/** Stores the account's only report, replacing any earlier one under a new id. */
export async function upsertReport(ex: Executor, reporterId: string, playerId: string, note: string) {
  // One statement: deleting first would hold the old report while the insert waits for
  // the account row, which deadlocks with account deletion.
  await ex.execute(sql`insert into ${reports} (reporter_id, player_id, note)
    values (${reporterId}, ${playerId}, ${note})
    on conflict (reporter_id) do update set id = gen_random_uuid(), player_id = excluded.player_id,
      note = excluded.note, reported_at = clock_timestamp(), dismissed_at = null`);
}

export async function deleteAccountReport(ex: Executor, reporterId: string) {
  await ex.delete(reports).where(eq(reports.reporter_id, reporterId));
}

export async function listSitePlayerClaims(ex: Executor): Promise<SitePlayerClaim[]> {
  const rows = await ex.select({
    id: claims.id, userId: claims.user_id, email: user_emails.email,
    accountAvailable: sql<boolean>`${isNotNull(active_user_emails.id)}`,
    claimedAt: claims.claimed_at,
    player: { id: players.id, player_number: players.player_number, full_name: players.full_name, nickname: players.nickname },
  }).from(claims).innerJoin(players, eq(players.id, claims.player_id))
    .leftJoin(user_emails, eq(user_emails.id, claims.user_id))
    .leftJoin(active_user_emails, eq(active_user_emails.id, claims.user_id))
    .orderBy(claims.claimed_at, claims.id);
  return rows.map(row => ({ ...row, claimedAt: toIsoTimestamp(row.claimedAt) }));
}

export async function deleteClaim(ex: Executor, id: string) {
  const [row] = await ex.delete(claims).where(eq(claims.id, id))
    .returning({
      userId: claims.user_id, playerId: claims.player_id,
      playerNumber: sql<number>`(select player_number from public.players where id = player_id)`,
    });
  return row;
}
