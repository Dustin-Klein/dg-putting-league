import 'server-only';
import { and, eq } from 'drizzle-orm';
import { second_chance_declines as declines } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';

export async function getDeclinedPlayerIds(ex: Executor, eventId: string) {
  const rows = await ex.select({ id: declines.player_id }).from(declines).where(eq(declines.event_id, eventId));
  return rows.map(row => row.id);
}

export async function insertDecline(ex: Executor, eventId: string, playerId: string) {
  await ex.insert(declines).values({ event_id: eventId, player_id: playerId }).onConflictDoNothing();
}

export async function deleteDecline(ex: Executor, eventId: string, playerId: string) {
  await ex.delete(declines).where(and(eq(declines.event_id, eventId), eq(declines.player_id, playerId)));
}
