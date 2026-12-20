import { and, eq, sql } from 'drizzle-orm';
import { toIsoTimestamp } from '@/lib/db/mappers';
import { player_claims as claims, players } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import type { MyPlayerClaim, PlayerClaimStatus } from '@/lib/types/player-claim';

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
