import 'server-only';
import { eq, ilike, inArray } from 'drizzle-orm';
import type { Executor } from '@/lib/db/tx';
import { event_players, league_player_settings, players } from '@/lib/db/schema';
import type { PlayerSearchResult } from '@/lib/types/player';

export interface InsertPlayerInput {
  full_name: string;
  email?: string;
  nickname?: string;
  setting?: { league_id: string; default_pool: 'A' | 'B' };
}

/**
 * Insert a new player, and their league setting when they have a default pool.
 * Two inserts: run it in the caller's transaction.
 */
export async function insertPlayer(
  ex: Executor,
  playerData: InsertPlayerInput
): Promise<{ id: string }> {
  const [newPlayer] = await ex
    .insert(players)
    .values({
      full_name: playerData.full_name,
      email: playerData.email,
      nickname: playerData.nickname,
    })
    .returning({ id: players.id });

  if (playerData.setting) {
    await ex.insert(league_player_settings).values({
      player_id: newPlayer.id,
      ...playerData.setting,
    });
  }

  return { id: newPlayer.id };
}

/**
 * Search players by name (case-insensitive substring match)
 */
export async function searchPlayersByName(
  ex: Executor,
  rawTerm: string,
  limit: number = 10
): Promise<PlayerSearchResult[]> {
  const escaped = rawTerm.replace(/[%_\\]/g, '\\$&');
  return ex
    .select({
      id: players.id,
      full_name: players.full_name,
      player_number: players.player_number,
    })
    .from(players)
    .where(ilike(players.full_name, `%${escaped}%`))
    .limit(limit);
}

/**
 * Search players by player number (exact match)
 */
export async function searchPlayersByNumber(
  ex: Executor,
  playerNumber: number,
  limit: number = 10
): Promise<PlayerSearchResult[]> {
  return ex
    .select({
      id: players.id,
      full_name: players.full_name,
      player_number: players.player_number,
    })
    .from(players)
    .where(eq(players.player_number, playerNumber))
    .limit(limit);
}

/**
 * Get player IDs in an event
 */
export async function getPlayerIdsInEvent(
  ex: Executor,
  eventId: string
): Promise<string[]> {
  const rows = await ex
    .select({ player_id: event_players.player_id })
    .from(event_players)
    .where(eq(event_players.event_id, eventId));

  return rows.map((r) => r.player_id);
}

/** Names for the given players, in no particular order. */
export async function getPlayerNames(
  ex: Executor,
  playerIds: string[]
): Promise<Array<{ player_id: string; full_name: string }>> {
  if (playerIds.length === 0) return [];
  return ex
    .select({ player_id: players.id, full_name: players.full_name })
    .from(players)
    .where(inArray(players.id, playerIds));
}
