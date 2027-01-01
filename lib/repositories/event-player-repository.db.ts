import 'server-only';
import { and, count, eq, gte, inArray, isNull, notExists, sql, sum } from 'drizzle-orm';
import type { Executor } from '@/lib/db/tx';
import { event_players, events, leagues, frame_results, league_player_settings, players, team_member_substitutions } from '@/lib/db/schema';
import { toIsoTimestamp, toNumber } from '@/lib/db/mappers';
import { BadRequestError, InternalError, NotFoundError } from '@/lib/errors';
import { chunks } from '@/lib/db/batch';
import type { EventPlayer, PaymentType } from '@/lib/types/player';

export interface EventPlayerData {
  id: string;
  event_id: string;
  player_id: string;
  created_at: string;
  payment_type: PaymentType | null;
  pool: 'A' | 'B' | null;
  pfa_score: number | null;
  scoring_method: 'qualification' | 'pfa' | 'default' | null;
  zone: number | null;
  putt_distance_ft: number;
}

function mapEventPlayerData(row: typeof event_players.$inferSelect): EventPlayerData {
  return {
    id: row.id,
    event_id: row.event_id,
    player_id: row.player_id,
    payment_type: row.payment_type as PaymentType | null,
    created_at: toIsoTimestamp(row.created_at),
    pool: row.pool,
    pfa_score: toNumber(row.pfa_score),
    scoring_method: row.scoring_method as EventPlayerData['scoring_method'],
    zone: row.zone,
    putt_distance_ft: toNumber(row.putt_distance_ft),
  };
}

function mapJoinedEventPlayer(row: {
  eventPlayer: typeof event_players.$inferSelect;
  player: Pick<typeof players.$inferSelect, 'id' | 'full_name' | 'nickname' | 'created_at' | 'player_number'> &
    Pick<typeof league_player_settings.$inferSelect, 'default_pool'>;
}): EventPlayer {
  return {
    ...mapEventPlayerData(row.eventPlayer),
    player: { ...row.player, created_at: toIsoTimestamp(row.player.created_at) },
  };
}

const joinedPlayerColumns = {
  id: players.id,
  full_name: players.full_name,
  nickname: players.nickname,
  created_at: players.created_at,
  default_pool: sql<'A' | 'B'>`coalesce(${league_player_settings.default_pool}, 'B')`,
  player_number: players.player_number,
};

export async function getEventPlayerByPlayerAndEvent(
  ex: Executor,
  eventId: string,
  playerId: string
): Promise<EventPlayerData | null> {
  const [row] = await ex.select().from(event_players)
    .where(and(eq(event_players.event_id, eventId), eq(event_players.player_id, playerId)))
    .limit(1);
  return row ? mapEventPlayerData(row) : null;
}

/** Enter a player putting from `puttDistanceFt`; handicap events then snapshot the entry's zone. */
export async function insertEventPlayer(
  ex: Executor,
  eventId: string,
  playerId: string,
  puttDistanceFt: number
): Promise<string> {
  const [row] = await ex.insert(event_players)
    .values({ event_id: eventId, player_id: playerId, putt_distance_ft: String(puttDistanceFt) })
    .returning({ id: event_players.id });
  if (!row) throw new InternalError('Failed to add player to event');
  return row.id;
}

/**
 * Enter players into an event with a seeding score. Every other column (payment_type,
 * pool, qualification_seed) starts NULL: it belongs to this event, not to any other.
 */
export async function insertScoredEventPlayers(
  ex: Executor,
  eventId: string,
  entrants: Array<{ player_id: string; pfa_score: number; scoring_method: 'pfa' | 'default' }>,
  puttDistanceFt: number
): Promise<void> {
  if (entrants.length === 0) return;
  await ex.insert(event_players).values(entrants.map((entrant) => ({
    event_id: eventId,
    player_id: entrant.player_id,
    putt_distance_ft: String(puttDistanceFt),
    pfa_score: String(entrant.pfa_score),
    scoring_method: entrant.scoring_method,
  })));
}

/**
 * Enter a player who joins after teams exist (a substitute or a late team), with their
 * seeding score, pool and payment set at once.
 */
export async function insertLateEventPlayer(
  ex: Executor,
  eventId: string,
  entrant: {
    player_id: string;
    putt_distance_ft: number;
    pool: 'A' | 'B' | null;
    pfa_score: number;
    scoring_method: 'qualification' | 'pfa' | 'default';
    payment_type: PaymentType | null;
    counts_toward_payout?: boolean;
  }
): Promise<string> {
  const [row] = await ex.insert(event_players)
    .values({
      event_id: eventId,
      player_id: entrant.player_id,
      putt_distance_ft: String(entrant.putt_distance_ft),
      pool: entrant.pool,
      pfa_score: String(entrant.pfa_score),
      scoring_method: entrant.scoring_method,
      payment_type: entrant.payment_type,
      counts_toward_payout: entrant.counts_toward_payout ?? true,
    })
    .returning({ id: event_players.id });
  if (!row) throw new InternalError('Failed to add player to event');
  return row.id;
}

export function notSubstitutedOut(ex: Executor, eventId: string) {
  return notExists(ex.select({ id: team_member_substitutions.out_event_player_id })
    .from(team_member_substitutions)
    .where(and(
      eq(team_member_substitutions.event_id, eventId),
      eq(team_member_substitutions.out_event_player_id, event_players.id)
    )));
}

export async function getEventPlayer(
  ex: Executor, eventId: string, eventPlayerId: string, options?: { excludeSubstitutedOut?: boolean }
): Promise<EventPlayer> {
  const [row] = await getEventPlayersBulk(ex, eventId, [eventPlayerId], options);
  if (!row && options?.excludeSubstitutedOut) throw new NotFoundError('Event player not found');
  if (!row) throw new InternalError('Failed to fetch event player');
  return row;
}

/**
 * Lock an entry (`FOR NO KEY UPDATE`) and return its payment, or null when it isn't in
 * the event. Payment changes wait; frame inserts, which reference the entry, don't.
 */
export async function lockEventPlayerPayment(
  ex: Executor,
  eventId: string,
  eventPlayerId: string
): Promise<{ payment_type: PaymentType | null } | null> {
  const [row] = await ex.select({ payment_type: event_players.payment_type }).from(event_players)
    .where(and(eq(event_players.id, eventPlayerId), eq(event_players.event_id, eventId)))
    .for('no key update');
  return row ? { payment_type: row.payment_type as PaymentType | null } : null;
}

export async function getEventPlayersBulk(
  ex: Executor,
  eventId: string,
  eventPlayerIds: string[],
  options?: { excludeSubstitutedOut?: boolean }
): Promise<EventPlayer[]> {
  if (eventPlayerIds.length === 0) return [];
  const rows = await ex.select({ eventPlayer: event_players, player: joinedPlayerColumns })
    .from(event_players)
    .innerJoin(players, eq(players.id, event_players.player_id))
    .innerJoin(events, eq(events.id, event_players.event_id))
    .leftJoin(league_player_settings, and(
      eq(league_player_settings.player_id, players.id),
      eq(league_player_settings.league_id, events.league_id)
    ))
    .where(and(
      eq(event_players.event_id, eventId),
      inArray(event_players.id, eventPlayerIds),
      options?.excludeSubstitutedOut ? notSubstitutedOut(ex, eventId) : undefined
    ));
  return rows.map(mapJoinedEventPlayer);
}

export async function deleteEventPlayer(ex: Executor, eventId: string, eventPlayerId: string): Promise<void> {
  await ex.delete(event_players)
    .where(and(eq(event_players.id, eventPlayerId), eq(event_players.event_id, eventId)));
}

/**
 * Delete the listed entries of this event that are still unpaid and in the draw; returns
 * the deleted ids. One statement, so an entry marked paid meanwhile is kept.
 */
export async function deleteUnpaidEventPlayers(
  ex: Executor,
  eventId: string,
  eventPlayerIds: string[]
): Promise<string[]> {
  if (eventPlayerIds.length === 0) return [];
  const rows = await ex.delete(event_players)
    .where(and(
      eq(event_players.event_id, eventId),
      inArray(event_players.id, eventPlayerIds),
      isNull(event_players.payment_type),
      notSubstitutedOut(ex, eventId)
    ))
    .returning({ id: event_players.id });
  return rows.map((row) => row.id);
}

export async function updateEventPlayerPayment(
  ex: Executor,
  eventId: string,
  playerId: string,
  paymentType: PaymentType | null
): Promise<{ id: string; payment_type: PaymentType | null } | null> {
  const [row] = await ex.update(event_players).set({ payment_type: paymentType })
    .where(and(eq(event_players.event_id, eventId), eq(event_players.player_id, playerId)))
    .returning({ id: event_players.id, payment_type: event_players.payment_type });
  return row ? { id: row.id, payment_type: row.payment_type as PaymentType | null } : null;
}

/** Aggregate all recent frame history for each player, including hand-entered rows. */
export async function getPfaScoresBulk(
  ex: Executor,
  playerIds: string[],
  sinceDate: Date,
  context: { leagueId: string; puttDistanceFt: number }
): Promise<Map<string, { totalPutts: number; frameCount: number }>> {
  if (playerIds.length === 0) return new Map();
  const rows = await ex.select({
    player_id: event_players.player_id,
    total_putts: sum(frame_results.putts_made),
    frame_count: count(frame_results.id),
  }).from(frame_results)
    .innerJoin(event_players, eq(event_players.id, frame_results.event_player_id))
    .innerJoin(events, eq(events.id, event_players.event_id))
    .innerJoin(leagues, eq(leagues.id, events.league_id))
    .where(and(
      inArray(event_players.player_id, playerIds),
      gte(frame_results.recorded_at, sinceDate.toISOString()),
      sql`(${events.league_id} = ${context.leagueId} or
        (${leagues.history_verified} and abs(${frame_results.putt_distance_ft} - ${context.puttDistanceFt}) <= 1))`
    ))
    .groupBy(event_players.player_id);

  return new Map(rows.map((row) => [row.player_id, {
    totalPutts: toNumber(row.total_putts ?? 0),
    frameCount: toNumber(row.frame_count),
  }]));
}

export async function getEventRosterIds(ex: Executor, eventId: string) {
  const rows = await ex
    .select({ id: event_players.id, outId: team_member_substitutions.out_event_player_id })
    .from(event_players)
    .leftJoin(team_member_substitutions, and(
      eq(team_member_substitutions.event_id, event_players.event_id),
      eq(team_member_substitutions.out_event_player_id, event_players.id)
    ))
    .where(eq(event_players.event_id, eventId));
  return {
    entryIds: rows.map(row => row.id),
    substitutedOutIds: rows.flatMap(row => row.outId === null ? [] : [row.outId]),
  };
}

export interface PlayerScoreRow {
  event_player_id: string;
  /** Null for every format but the random doubles draw. */
  pool: 'A' | 'B' | null;
  pfa_score: number;
  scoring_method: string;
}

export async function applyPlayerScores(
  ex: Executor,
  eventId: string,
  assignments: PlayerScoreRow[]
): Promise<void> {
  const expected = new Set(assignments.map((a) => a.event_player_id));
  if (expected.size !== assignments.length) {
    throw new BadRequestError('Each player can be scored only once');
  }

  const updated = new Set<string>();
  for (const batch of chunks(assignments)) {
    const values = sql.join(
      batch.map((a) => sql`(${a.event_player_id}::uuid, ${a.pool}::putting_league.pool_type, ${String(a.pfa_score)}::numeric, ${a.scoring_method}::text)`),
      sql`, `
    );
    const rows = await ex.execute<{ id: string }>(sql`
      update ${event_players} as ep
      set pool = v.pool, pfa_score = v.pfa_score, scoring_method = v.scoring_method
      from (values ${values}) as v(id, pool, pfa_score, scoring_method)
      where ep.id = v.id and ep.event_id = ${eventId}
      returning ep.id`);
    for (const row of rows) updated.add(row.id);
  }

  const missing = [...expected].find((id) => !updated.has(id));
  if (missing) throw new NotFoundError(`Event player not found: ${missing}`);
}

/** Clear the seeding scores and pools recorded when bracket play started. */
export async function clearPlayerScores(ex: Executor, eventId: string): Promise<void> {
  await ex.update(event_players)
    .set({ pool: null, pfa_score: null, scoring_method: null })
    .where(eq(event_players.event_id, eventId));
}
