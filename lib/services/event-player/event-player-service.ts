import 'server-only';
import { eligibleRoster } from '@/lib/utils/roster-check';
import {
  NotFoundError,
  BadRequestError,
} from '@/lib/errors';
import { requireEventAdmin } from '@/lib/services/auth/require-event-admin';
import { PaymentType } from '@/lib/types/player';
import { EventWithDetails } from '@/lib/types/event';
import { lockEvent, withTransaction, type Executor, type Tx } from '@/lib/db/tx';
import * as eventPlayerRepo from '@/lib/repositories/event-player-repository.db';
import { insertPlayer } from '@/lib/repositories/player-repository.db';
import { getEventBracketConfig, getNewEventPlayerIds, type EventBracketConfig } from '@/lib/repositories/event-repository.db';
import { previewEntryZones, refreshEntrySnapshots } from '@/lib/services/handicap/snapshot';

/** Number of months of historical frame data used for PFA scoring */
export const PFA_LOOKBACK_MONTHS = 18;

/** Returns the cutoff date for PFA lookback from the current time */
export function getPfaSinceDate(): Date {
  const since = new Date();
  since.setMonth(since.getMonth() - PFA_LOOKBACK_MONTHS);
  return since;
}

/**
 * A player's server-computed seeding score: qualification total when the event
 * has a qualification round, otherwise PFA.
 */
export interface PlayerScore {
  eventPlayerId: string;
  playerId: string;
  playerName: string;
  pfaScore: number;
  scoringMethod: 'qualification' | 'pfa' | 'default';
  defaultPool: 'A' | 'B';
}

/**
 * Pool assignment data structure for atomic transition
 */
export interface PoolAssignment extends PlayerScore {
  pool: 'A' | 'B';
}

/** Take the event lock, then the event row, so the status read here holds until the transaction ends. */
async function lockEventForRosterChange(tx: Tx, eventId: string): Promise<EventBracketConfig> {
  await lockEvent(tx, eventId);
  // Qualification scoring holds the event row FOR SHARE without the event lock; FOR UPDATE waits for it.
  const event = await getEventBracketConfig(tx, eventId, { lock: 'update' });
  if (!event) throw new NotFoundError('Event not found');
  return event;
}

async function lockOpenEntry(tx: Tx, eventId: string): Promise<EventBracketConfig> {
  const event = await lockEventForRosterChange(tx, eventId);
  if (event.status !== 'pre-bracket') {
    throw new BadRequestError('Players can only be added to events in pre-bracket status');
  }
  return event;
}

async function enterPlayer(tx: Tx, event: EventBracketConfig, playerId: string) {
  const insertedId = await eventPlayerRepo.insertEventPlayer(tx, event.id, playerId, event.putt_distance_ft);
  // A handicap entry gets the player's zone (opening their first period if needed).
  await refreshEntrySnapshots(tx, event.id, { entryIds: [insertedId] });
  const [entry, newIds] = await Promise.all([
    eventPlayerRepo.getEventPlayer(tx, event.id, insertedId),
    getNewEventPlayerIds(tx, event.id, [insertedId]),
  ]);
  return { ...entry, is_new: newIds.includes(insertedId) };
}

/**
 * Add a player to an event
 */
export async function addPlayerToEvent(eventId: string, playerId: string) {
  const { pg } = await requireEventAdmin(eventId);

  return withTransaction(pg, async (tx) => {
    const event = await lockOpenEntry(tx, eventId);
    const existingPlayer = await eventPlayerRepo.getEventPlayerByPlayerAndEvent(tx, eventId, playerId);
    if (existingPlayer) throw new BadRequestError('Player is already in this event');
    return enterPlayer(tx, event, playerId);
  });
}

/**
 * Create a player, with their default pool in the event's league, and enter them in
 * the event. All or nothing: a failed entry leaves no player behind.
 */
export async function createPlayerInEvent(
  eventId: string,
  input: { name: string; email: string; nickname?: string; defaultPool?: 'A' | 'B' }
) {
  const { pg } = await requireEventAdmin(eventId);

  return withTransaction(pg, async (tx) => {
    const event = await lockOpenEntry(tx, eventId);
    const player = await insertPlayer(tx, {
      full_name: input.name,
      email: input.email,
      nickname: input.nickname,
      setting: input.defaultPool ? { league_id: event.league_id, default_pool: input.defaultPool } : undefined,
    });
    return enterPlayer(tx, event, player.id);
  });
}

/**
 * The zone and distance each player would putt from if entered now (admin), for
 * showing the difference before a substitution or late add. Writes nothing.
 */
export async function previewPlayerZones(
  eventId: string,
  playerIds: string[]
): Promise<Array<{ player_id: string; zone: number | null; putt_distance_ft: number }>> {
  const { pg } = await requireEventAdmin(eventId);
  const preview = await previewEntryZones(pg, eventId, playerIds);
  return playerIds.map((playerId) => ({ player_id: playerId, ...preview.get(playerId)! }));
}

/**
 * Remove a player from an event
 */
export async function removePlayerFromEvent(
  eventId: string,
  eventPlayerId: string
) {
  if (!eventPlayerId) {
    throw new BadRequestError('Event Player ID is required');
  }

  const { pg } = await requireEventAdmin(eventId);

  await withTransaction(pg, async (tx) => {
    const event = await lockEventForRosterChange(tx, eventId);
    if (event.status !== 'pre-bracket') {
      throw new BadRequestError('Players can only be removed from events in pre-bracket status');
    }
    await eventPlayerRepo.deleteEventPlayer(tx, eventId, eventPlayerId);
  });

  return { success: true };
}

/**
 * Remove the listed players who are still unpaid and in the draw. Returns the removed
 * entry ids: listed players marked paid or removed in the meantime are left out.
 */
export async function removeUnpaidPlayers(eventId: string, eventPlayerIds: string[]): Promise<string[]> {
  const { pg } = await requireEventAdmin(eventId);

  return withTransaction(pg, async (tx) => {
    const event = await lockEventForRosterChange(tx, eventId);
    if (event.status !== 'pre-bracket') {
      throw new BadRequestError(event.status === 'created'
        ? 'Registration isn’t open for this event yet'
        : 'The bracket has already started, so players can’t be removed anymore');
    }
    return eventPlayerRepo.deleteUnpaidEventPlayers(tx, eventId, eventPlayerIds);
  });
}

/**
 * Update player payment status
 */
export async function updatePlayerPayment(eventId: string, playerId: string, paymentType: PaymentType | null) {
  const { pg } = await requireEventAdmin(eventId);

  const result = await eventPlayerRepo.updateEventPlayerPayment(pg, eventId, playerId, paymentType);

  if (!result) {
    throw new NotFoundError('Player not found in this event');
  }

  return result;
}

interface PoolInput {
  score: number;
  scoringMethod: 'qualification' | 'pfa' | 'default';
  defaultPool: 'A' | 'B';
}

/**
 * Assigns pools to players based on scores and default pool preferences.
 * Returns assignments in the same order as the input array.
 */
function assignPools(players: PoolInput[]): { pool: 'A' | 'B' }[] {
  const indexed = players.map((p, i) => ({ ...p, originalIndex: i }));

  const scoredPlayers = indexed.filter(p => p.scoringMethod !== 'default');
  const defaultPlayers = indexed.filter(p => p.scoringMethod === 'default');

  scoredPlayers.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (a.defaultPool !== b.defaultPool) {
      return a.defaultPool === 'A' ? -1 : 1;
    }
    return 0;
  });

  const defaultAPlayers = defaultPlayers.filter(p => p.defaultPool === 'A');
  const defaultBPlayers = defaultPlayers.filter(p => p.defaultPool === 'B');
  const totalPlayers = scoredPlayers.length + defaultPlayers.length;
  const poolASize = Math.ceil(totalPlayers / 2);
  const poolBSize = totalPlayers - poolASize;

  const actualDefaultA = Math.min(defaultAPlayers.length, poolASize);
  const actualDefaultB = Math.min(defaultBPlayers.length, poolBSize);

  const result: { pool: 'A' | 'B' }[] = new Array(players.length);

  // Place default players, capping at pool capacity and overflowing to opposite pool
  defaultAPlayers.forEach((player, index) => {
    result[player.originalIndex] = { pool: index < actualDefaultA ? 'A' : 'B' };
  });
  defaultBPlayers.forEach((player, index) => {
    result[player.originalIndex] = { pool: index < actualDefaultB ? 'B' : 'A' };
  });

  // Fill remaining spots with scored players (highest scores to A)
  const remainingA = poolASize - actualDefaultA - Math.max(0, defaultBPlayers.length - actualDefaultB);
  const scoredForA = Math.min(Math.max(0, remainingA), scoredPlayers.length);

  scoredPlayers.forEach((player, index) => {
    result[player.originalIndex] = { pool: index < scoredForA ? 'A' : 'B' };
  });

  return result;
}

/**
 * Each player's PFA over the lookback window (own and eligible verified history),
 * or a 'default' score of 0 when they have no frames in it. Callers authorize first.
 */
export async function computePfaScores(
  ex: Executor,
  playerIds: string[],
  context: { leagueId: string; puttDistanceFt: number }
): Promise<Map<string, { score: number; scoringMethod: 'pfa' | 'default' }>> {
  const pfaData = await eventPlayerRepo.getPfaScoresBulk(ex, playerIds, getPfaSinceDate(), context);
  return new Map(playerIds.map((playerId) => {
    const data = pfaData.get(playerId);
    return [
      playerId,
      data && data.frameCount > 0
        ? { score: data.totalPutts / data.frameCount, scoringMethod: 'pfa' as const }
        : { score: 0, scoringMethod: 'default' as const },
    ];
  }));
}

/**
 * Compute every player's seeding score without persisting.
 * Used by transitionEventToBracket, which persists the scores when the bracket starts.
 */
export async function computePlayerScores(
  eventId: string,
  event: EventWithDetails
): Promise<PlayerScore[]> {
  const { pg } = await requireEventAdmin(eventId);
  return computePlayerScoresDb(pg, eventId, event);
}

/**
 * `computePlayerScores` for a caller that has already authorized as event admin and
 * holds that connection, so a composite operation checks permission once.
 */
export async function computePlayerScoresDb(
  pg: Executor,
  eventId: string,
  event: EventWithDetails
): Promise<PlayerScore[]> {
  const players = eligibleRoster(event.players ?? [], event.substituted_out_ids);
  if (players.length === 0) {
    throw new BadRequestError('No players registered for this event');
  }

  // Check if pools are already assigned
  const playersWithPools = players.filter(player => player.pool);
  if (playersWithPools.length > 0) {
    throw new BadRequestError('Players have already been assigned to pools');
  }

  // Calculate scores for each player
  let playersWithScores: Array<{
    eventPlayerId: string;
    playerId: string;
    playerName: string;
    score: number;
    scoringMethod: 'qualification' | 'pfa' | 'default';
    defaultPool: 'A' | 'B';
  }>;

  if (event.qualification_round_enabled) {
    const totals = await eventPlayerRepo.getQualificationScores(pg, eventId);
    playersWithScores = players.map((eventPlayer) => ({
      eventPlayerId: eventPlayer.id,
      playerId: eventPlayer.player_id,
      playerName: eventPlayer.player.full_name,
      score: totals.get(eventPlayer.id) ?? 0,
      scoringMethod: 'qualification' as const,
      defaultPool: (eventPlayer.player.default_pool || 'B') as 'A' | 'B',
    }));
  } else {
    const pfaScores = await computePfaScores(pg, players.map((ep) => ep.player_id), {
      leagueId: event.league_id, puttDistanceFt: event.putt_distance_ft,
    });

    playersWithScores = players.map((eventPlayer) => {
      const { score, scoringMethod } = pfaScores.get(eventPlayer.player_id)!;
      return {
        eventPlayerId: eventPlayer.id,
        playerId: eventPlayer.player_id,
        playerName: eventPlayer.player.full_name,
        score,
        scoringMethod,
        defaultPool: (eventPlayer.player.default_pool || 'B') as 'A' | 'B',
      };
    });
  }

  return playersWithScores.map((player) => ({
    eventPlayerId: player.eventPlayerId,
    playerId: player.playerId,
    playerName: player.playerName,
    pfaScore: player.score,
    scoringMethod: player.scoringMethod,
    defaultPool: player.defaultPool,
  }));
}

/**
 * Split players into Pool A (top half) and Pool B (bottom half), honoring default
 * pools for unscored players. Sorted Pool A first, then by score.
 */
export function assignPoolsFromScores(players: PlayerScore[]): PoolAssignment[] {
  const computed = assignPools(players.map(p => ({
    score: p.pfaScore,
    scoringMethod: p.scoringMethod,
    defaultPool: p.defaultPool,
  })));

  const assignments: PoolAssignment[] = players.map((player, i) => ({
    ...player,
    pool: computed[i].pool,
  }));

  return assignments.sort((a, b) => {
    if (a.pool !== b.pool) {
      return a.pool === 'A' ? -1 : 1;
    }
    return b.pfaScore - a.pfaScore;
  });
}

/**
 * Compute pool assignments for all players in an event without persisting.
 *
 * Returns an array of pool assignments sorted by score (top half -> Pool A, bottom half -> Pool B)
 */
export async function computePoolAssignments(
  eventId: string,
  event: EventWithDetails
): Promise<PoolAssignment[]> {
  return assignPoolsFromScores(await computePlayerScores(eventId, event));
}
