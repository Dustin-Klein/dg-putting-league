import { and, count, countDistinct, desc, eq, inArray, isNotNull, max, or, sql } from 'drizzle-orm';
import { active_user_emails, user_emails } from '@/lib/db/auth-schema';
import { toIsoTimestamp } from '@/lib/db/mappers';
import { event_players, events, leagues, player_claims as claims, players } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import type { MyPlayerClaim, PlayerClaimStatus, SitePlayerClaim } from '@/lib/types/player-claim';

export async function findAccountClaim(ex: Executor, userId: string): Promise<MyPlayerClaim | null> {
  const [claim] = await ex.select({
    id: claims.id,
    status: sql<PlayerClaimStatus>`${claims.status}`,
    requestedAt: claims.requested_at,
    player: { id: players.id, player_number: players.player_number, full_name: players.full_name },
  }).from(claims).innerJoin(players, eq(players.id, claims.player_id))
    .where(eq(claims.user_id, userId));
  return claim ? { ...claim, requestedAt: toIsoTimestamp(claim.requestedAt) } : null;
}

export async function deleteRejectedClaim(ex: Executor, userId: string) {
  await ex.delete(claims).where(and(eq(claims.user_id, userId), eq(claims.status, 'rejected')));
}

export async function insertPendingClaim(ex: Executor, userId: string, playerId: string) {
  // app_server can insert only these columns, so omit even explicit DEFAULTs.
  await ex.execute(sql`
    insert into ${claims} (user_id, player_id) values (${userId}, ${playerId})
    on conflict (user_id) do nothing
  `);
}

export async function deletePendingClaim(ex: Executor, userId: string, claimId: string) {
  const rows = await ex.delete(claims).where(and(
    eq(claims.id, claimId), eq(claims.user_id, userId), eq(claims.status, 'pending')
  )).returning({ id: claims.id });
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
