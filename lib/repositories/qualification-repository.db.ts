import 'server-only';
import { and, asc, count, eq, inArray, isNotNull, sql, sum } from 'drizzle-orm';
import type { Executor } from '@/lib/db/tx';
import { events, event_players, players, qualification_frames, qualification_rounds } from '@/lib/db/schema';
import { toIsoTimestamp, toNumber } from '@/lib/db/mappers';
import { InternalError, NotFoundError } from '@/lib/errors';
import { notSubstitutedOut } from './event-player-repository.db';
import { entryZoneStamp } from './frame-repository.db';

export interface QualificationRound {
  id: string;
  event_id: string;
  frame_count: number;
  status: 'not_started' | 'in_progress' | 'completed';
  created_by: string | null;
  created_at: string;
}

export interface QualificationFrame {
  id: string;
  qualification_round_id: string;
  event_id: string;
  event_player_id: string;
  frame_number: number;
  putts_made: number;
  points_earned: number;
  recorded_by: string | null;
  recorded_at: string;
}

export interface PlayerQualificationStatus {
  event_player_id: string;
  player_id: string;
  player_name: string;
  frames_completed: number;
  total_frames_required: number;
  total_points: number;
  is_complete: boolean;
}

function mapRound(row: typeof qualification_rounds.$inferSelect): QualificationRound {
  return { ...row, created_at: toIsoTimestamp(row.created_at) };
}

function mapFrame(row: typeof qualification_frames.$inferSelect): QualificationFrame {
  // Scorers can read these frames. Keep zone stamps and the recorder's auth ID private.
  return {
    id: row.id,
    qualification_round_id: row.qualification_round_id,
    event_id: row.event_id,
    event_player_id: row.event_player_id,
    frame_number: row.frame_number,
    putts_made: row.putts_made,
    points_earned: row.points_earned,
    recorded_by: null,
    recorded_at: toIsoTimestamp(row.recorded_at),
  };
}

export interface QualificationEventSettings {
  status: string;
  qualification_round_enabled: boolean;
  qualification_distance_ft: number | null;
  qualification_frame_count: number;
  bonus_point_enabled: boolean;
}

const qualificationEventColumns = {
  status: events.status,
  qualification_round_enabled: events.qualification_round_enabled,
  qualification_distance_ft: events.qualification_distance_ft,
  qualification_frame_count: events.qualification_frame_count,
  bonus_point_enabled: events.bonus_point_enabled,
};

/** The event's qualification settings, for reads; writes use `lockQualificationEvent`. */
export async function getQualificationEvent(ex: Executor, eventId: string): Promise<QualificationEventSettings | null> {
  const [row] = await ex.select(qualificationEventColumns).from(events).where(eq(events.id, eventId));
  return row ? { ...row, qualification_distance_ft: toNumber(row.qualification_distance_ft) } : null;
}

/**
 * Lock the event row (`FOR SHARE`) and return its qualification settings, so a write
 * can check under the lock that the event still accepts qualification scores (bracket
 * start takes the row `FOR UPDATE`, so it can't commit in between).
 */
export async function lockQualificationEvent(ex: Executor, eventId: string): Promise<QualificationEventSettings | null> {
  const [row] = await ex.select(qualificationEventColumns).from(events).where(eq(events.id, eventId)).for('share');
  return row ? { ...row, qualification_distance_ft: toNumber(row.qualification_distance_ft) } : null;
}

/**
 * Get the event's qualification round, creating it if needed, and lock it
 * (`FOR UPDATE`) so callers can check a player's frame count without racing other
 * scorers. The event row is held `FOR SHARE` so the event can't leave qualification
 * mid-write. qualification_rounds has no unique(event_id), so first-round creation
 * is serialized with a transaction-scoped advisory lock instead of ON CONFLICT.
 */
export async function getOrCreateQualificationRound(
  ex: Executor,
  eventId: string,
  frameCount: number,
  createdBy: string | null = null
): Promise<QualificationRound> {
  const [event] = await ex.select({ id: events.id }).from(events)
    .where(eq(events.id, eventId)).for('share');
  if (!event) throw new NotFoundError('Event not found');

  const lockRound = async () => {
    const [row] = await ex.select().from(qualification_rounds)
      .where(eq(qualification_rounds.event_id, eventId)).for('update');
    return row;
  };

  const existing = await lockRound();
  if (existing) return mapRound(existing);

  await ex.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${'qualification-round:' + eventId}, 0))`
  );
  const raced = await lockRound();
  if (raced) return mapRound(raced);

  await ex.insert(qualification_rounds).values({
    event_id: eventId,
    frame_count: frameCount,
    status: 'not_started',
    created_by: createdBy,
  });

  const created = await lockRound();
  if (!created) throw new InternalError('Failed to create qualification round');
  return mapRound(created);
}

export async function getQualificationRoundFull(ex: Executor, eventId: string): Promise<QualificationRound | null> {
  const [row] = await ex.select().from(qualification_rounds)
    .where(eq(qualification_rounds.event_id, eventId)).limit(1);
  return row ? mapRound(row) : null;
}

export async function updateQualificationRoundStatus(
  ex: Executor,
  eventId: string,
  roundId: string,
  status: QualificationRound['status']
): Promise<void> {
  const updated = await ex.update(qualification_rounds).set({ status })
    .where(and(eq(qualification_rounds.id, roundId), eq(qualification_rounds.event_id, eventId)))
    .returning({ id: qualification_rounds.id });
  if (updated.length === 0) throw new NotFoundError('Qualification round not found');
}

export async function getPlayerQualificationFrames(
  ex: Executor,
  eventId: string,
  eventPlayerId: string
): Promise<QualificationFrame[]> {
  const rows = await ex.select().from(qualification_frames)
    .where(and(eq(qualification_frames.event_id, eventId), eq(qualification_frames.event_player_id, eventPlayerId)))
    .orderBy(asc(qualification_frames.frame_number));
  return rows.map(mapFrame);
}

export async function getQualificationFramesBulk(
  ex: Executor,
  eventId: string,
  eventPlayerIds: string[]
): Promise<Record<string, QualificationFrame[]>> {
  if (eventPlayerIds.length === 0) return {};
  const rows = await ex.select().from(qualification_frames)
    .where(and(eq(qualification_frames.event_id, eventId), inArray(qualification_frames.event_player_id, eventPlayerIds)))
    .orderBy(asc(qualification_frames.frame_number));
  const grouped: Record<string, QualificationFrame[]> = {};
  for (const row of rows) (grouped[row.event_player_id] ??= []).push(mapFrame(row));
  return grouped;
}

export async function getQualificationFrameAggregations(
  ex: Executor,
  eventId: string
): Promise<Record<string, { count: number; totalPoints: number }>> {
  const rows = await ex.select({
    event_player_id: qualification_frames.event_player_id,
    frame_count: count(qualification_frames.id),
    total_points: sum(qualification_frames.points_earned),
  }).from(qualification_frames)
    .where(eq(qualification_frames.event_id, eventId))
    .groupBy(qualification_frames.event_player_id);
  return Object.fromEntries(rows.map((row) => [row.event_player_id, {
    count: toNumber(row.frame_count),
    totalPoints: toNumber(row.total_points ?? 0),
  }]));
}

function qualificationStamp(eventPlayerId: string, distance: number | null) {
  return distance == null
    ? entryZoneStamp(eventPlayerId)
    : { putt_distance_ft: String(distance), zone_period_id: null };
}

export async function recordQualificationFrame(
  ex: Executor,
  data: {
    qualificationDistanceFt: number | null;
    qualificationRoundId: string;
    eventId: string;
    eventPlayerId: string;
    frameNumber: number;
    puttsMade: number;
    pointsEarned: number;
    recordedBy?: string | null;
  }
): Promise<QualificationFrame> {
  const [ownedPlayer] = await ex.select({ id: event_players.id }).from(event_players)
    .where(and(eq(event_players.id, data.eventPlayerId), eq(event_players.event_id, data.eventId)))
    .limit(1);
  if (!ownedPlayer) throw new NotFoundError('Event player not found');

  const [frame] = await ex.insert(qualification_frames).values({
    qualification_round_id: data.qualificationRoundId,
    event_id: data.eventId,
    event_player_id: data.eventPlayerId,
    frame_number: data.frameNumber,
    putts_made: data.puttsMade,
    points_earned: data.pointsEarned,
    recorded_by: data.recordedBy ?? null,
    recorded_at: sql`now()`,
    ...qualificationStamp(data.eventPlayerId, data.qualificationDistanceFt),
  }).onConflictDoUpdate({
    target: [qualification_frames.event_player_id, qualification_frames.frame_number],
    set: {
      qualification_round_id: data.qualificationRoundId,
      event_id: data.eventId,
      putts_made: data.puttsMade,
      points_earned: data.pointsEarned,
      recorded_by: data.recordedBy ?? null,
      recorded_at: sql`now()`,
    },
  }).returning();
  if (!frame) throw new InternalError('Failed to record qualification frame');
  return mapFrame(frame);
}

/**
 * Record several frames in one statement (insert, or overwrite the same player's frame
 * number). Each player and frame number may appear once. The caller holds the round lock
 * and has checked that every player belongs to the event. Returns the written frames.
 */
export async function recordQualificationFrames(
  ex: Executor,
  rows: Array<{
    qualificationDistanceFt: number | null;
    qualificationRoundId: string;
    eventId: string;
    eventPlayerId: string;
    frameNumber: number;
    puttsMade: number;
    pointsEarned: number;
    recordedBy?: string | null;
  }>
): Promise<QualificationFrame[]> {
  if (rows.length === 0) return [];
  const written = await ex.insert(qualification_frames).values(rows.map((row) => ({
    qualification_round_id: row.qualificationRoundId,
    event_id: row.eventId,
    event_player_id: row.eventPlayerId,
    frame_number: row.frameNumber,
    putts_made: row.puttsMade,
    points_earned: row.pointsEarned,
    recorded_by: row.recordedBy ?? null,
    recorded_at: sql`now()`,
    ...qualificationStamp(row.eventPlayerId, row.qualificationDistanceFt),
  }))).onConflictDoUpdate({
    target: [qualification_frames.event_player_id, qualification_frames.frame_number],
    set: {
      qualification_round_id: sql`excluded.qualification_round_id`,
      event_id: sql`excluded.event_id`,
      putts_made: sql`excluded.putts_made`,
      points_earned: sql`excluded.points_earned`,
      recorded_by: sql`excluded.recorded_by`,
      recorded_at: sql`now()`,
    },
  }).returning();
  if (written.length !== rows.length) throw new InternalError('Failed to record qualification frames');
  return written.map(mapFrame);
}

function eligibleForQualification(ex: Executor, eventId: string) {
  return and(
    eq(event_players.event_id, eventId),
    isNotNull(event_players.payment_type),
    notSubstitutedOut(ex, eventId)
  );
}

export async function getEventPlayersQualificationStatus(
  ex: Executor,
  eventId: string
): Promise<PlayerQualificationStatus[]> {
  const round = await getQualificationRoundFull(ex, eventId);
  if (!round) throw new InternalError('Qualification round configuration not found');

  const rows = await ex.select({
    event_player_id: event_players.id,
    player_id: event_players.player_id,
    player_name: players.full_name,
    frames_completed: count(qualification_frames.id),
    total_points: sum(qualification_frames.points_earned),
  }).from(event_players)
    .innerJoin(players, eq(players.id, event_players.player_id))
    .leftJoin(qualification_frames, and(
      eq(qualification_frames.event_player_id, event_players.id),
      eq(qualification_frames.event_id, eventId)
    ))
    .where(eligibleForQualification(ex, eventId))
    .groupBy(event_players.id, event_players.player_id, players.full_name);

  return rows.map((row) => {
    const framesCompleted = toNumber(row.frames_completed);
    return {
      event_player_id: row.event_player_id,
      player_id: row.player_id,
      player_name: row.player_name,
      frames_completed: framesCompleted,
      total_frames_required: round.frame_count,
      total_points: toNumber(row.total_points ?? 0),
      is_complete: framesCompleted >= round.frame_count,
    };
  });
}

export async function getPaidEventPlayers(ex: Executor, eventId: string): Promise<Array<{
  id: string;
  player_id: string;
  zone: number | null;
  putt_distance_ft: number;
  player: { id: string; full_name: string; nickname: string | null; player_number: number | null };
}>> {
  const rows = await ex.select({
    id: event_players.id,
    player_id: event_players.player_id,
    zone: event_players.zone,
    putt_distance_ft: event_players.putt_distance_ft,
    player: { id: players.id, full_name: players.full_name, nickname: players.nickname, player_number: players.player_number },
  }).from(event_players)
    .innerJoin(players, eq(players.id, event_players.player_id))
    .where(eligibleForQualification(ex, eventId));
  return rows.map((row) => ({ ...row, putt_distance_ft: Number(row.putt_distance_ft) }));
}
