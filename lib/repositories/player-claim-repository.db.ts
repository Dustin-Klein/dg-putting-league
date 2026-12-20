import { and, count, countDistinct, desc, eq, exists, inArray, isNotNull, max, or, sql } from 'drizzle-orm';
import { active_user_emails, user_emails } from '@/lib/db/auth-schema';
import { toIsoTimestamp } from '@/lib/db/mappers';
import { event_players, events, leagues, player_claims as claims, players } from '@/lib/db/schema';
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

export async function countPendingClaims(ex: Executor) {
  const [row] = await ex.select({ total: count() }).from(claims).where(eq(claims.status, 'pending'));
  return row.total;
}

export async function listSitePlayerClaims(ex: Executor): Promise<SitePlayerClaim[]> {
  const visible = inArray(claims.status, ['pending', 'approved']);
  const rows = await ex.select({
    id: claims.id, userId: claims.user_id, email: user_emails.email,
    accountAvailable: sql<boolean>`${isNotNull(active_user_emails.id)}`,
    status: sql<SitePlayerClaim['status']>`${claims.status}`,
    requestedAt: claims.requested_at, decidedAt: claims.decided_at,
    player: { id: players.id, player_number: players.player_number, full_name: players.full_name, nickname: players.nickname },
  }).from(claims).innerJoin(players, eq(players.id, claims.player_id))
    .leftJoin(user_emails, eq(user_emails.id, claims.user_id))
    .leftJoin(active_user_emails, eq(active_user_emails.id, claims.user_id))
    .where(visible).orderBy(desc(eq(claims.status, 'pending')), claims.requested_at, claims.id);

  const nights = countDistinct(events.event_date);
  const history = await ex.select({
    playerId: event_players.player_id, leagueId: leagues.id, name: leagues.name,
    nights, lastNight: max(events.event_date),
  }).from(event_players).innerJoin(events, eq(events.id, event_players.event_id))
    .innerJoin(leagues, eq(leagues.id, events.league_id))
    .where(and(
      inArray(event_players.player_id, ex.select({ id: claims.player_id }).from(claims).where(visible)),
      or(
        inArray(events.status, ['bracket', 'completed']),
        and(eq(events.status, 'pre-bracket'), eq(events.qualification_round_enabled, true))
      )
    ))
    .groupBy(event_players.player_id, leagues.id).orderBy(desc(nights), leagues.name, leagues.id);
  const byPlayer = new Map<string, SitePlayerClaim['leagues']>();
  for (const { playerId, lastNight, ...league } of history) {
    if (!lastNight) continue;
    const entries = byPlayer.get(playerId) ?? [];
    entries.push({ ...league, lastNight });
    byPlayer.set(playerId, entries);
  }
  return rows.map(row => ({
    ...row, requestedAt: toIsoTimestamp(row.requestedAt),
    decidedAt: row.decidedAt && toIsoTimestamp(row.decidedAt),
    leagues: byPlayer.get(row.player.id) ?? [],
  }));
}

const auditFields = {
  userId: claims.user_id, playerId: claims.player_id,
  playerNumber: sql<number>`(select player_number from public.players where id = player_id)`,
};

export async function updatePendingClaim(ex: Executor, id: string, status: 'approved' | 'rejected') {
  const [row] = await ex.update(claims).set({ status, decided_at: sql`now()` }).where(and(
    eq(claims.id, id), eq(claims.status, 'pending'),
    status === 'approved' ? inArray(claims.user_id, ex.select({ id: active_user_emails.id }).from(active_user_emails)) : undefined
  )).returning(auditFields);
  return row;
}

export async function deleteApprovedClaim(ex: Executor, id: string) {
  const [row] = await ex.delete(claims).where(and(eq(claims.id, id), eq(claims.status, 'approved')))
    .returning(auditFields);
  return row;
}
