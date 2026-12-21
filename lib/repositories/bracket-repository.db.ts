import 'server-only';
import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { Status, type Group, type Match, type Participant, type Round, type Stage } from 'brackets-model';
import type { Executor } from '@/lib/db/tx';
import { toIsoTimestamp } from '@/lib/db/mappers';
import {
  bracket_group,
  bracket_match,
  bracket_participant,
  bracket_round,
  bracket_stage,
  frame_results,
  match_frames,
} from '@/lib/db/schema';
import { applyMatchWriteRules } from './bracket-storage.db';
import { getFrameResultsForMatch } from './frame-repository.db';

export interface BracketMatchForReset {
  id: number;
  stage_id?: number;
  number: number;
  status: number;
  round_id: number;
  group_id: number;
  opponent1: { id?: number | null; position?: number; score?: number; result?: string } | null;
  opponent2: { id?: number | null; position?: number; score?: number; result?: string } | null;
}

export interface BracketResetContextStage {
  id: number;
  type: string;
  settings: { skipFirstRound?: boolean } | null;
}

export interface BracketResetContextGroup {
  id: number;
  number: number;
}

export interface BracketResetContextRound {
  id: number;
  group_id: number;
  number: number;
}

export interface BracketResetContextMatch extends BracketMatchForReset {
  stage_id: number;
  lane_id?: string | null;
}

export interface BracketResetContext {
  stage: BracketResetContextStage;
  groups: BracketResetContextGroup[];
  rounds: BracketResetContextRound[];
  matches: BracketResetContextMatch[];
}

export interface BracketStructure {
  stage: Stage;
  groups: Group[];
  rounds: Round[];
  matches: Match[];
  participants: Array<Participant & { team_id: string | null }>;
}

function mapTimestamp<T extends { created_at: string }>(row: T): T {
  return { ...row, created_at: toIsoTimestamp(row.created_at) };
}

function mapMatchTimestamps<T extends { created_at: string; updated_at: string | null; lane_assigned_at: string | null }>(
  row: T
): T {
  return {
    ...row,
    created_at: toIsoTimestamp(row.created_at),
    updated_at: toIsoTimestamp(row.updated_at),
    lane_assigned_at: toIsoTimestamp(row.lane_assigned_at),
  };
}

export async function bracketStageExists(ex: Executor, eventId: string): Promise<boolean> {
  return (await getStageForEvent(ex, eventId)) !== null;
}

export async function fetchBracketStructure(ex: Executor, eventId: string): Promise<BracketStructure | null> {
  const [stage] = await ex
    .select()
    .from(bracket_stage)
    .where(eq(bracket_stage.tournament_id, eventId))
    .limit(1);
  if (!stage) return null;

  const [groups, rounds, matches, participants] = await Promise.all([
    ex.select().from(bracket_group).where(eq(bracket_group.stage_id, stage.id)).orderBy(asc(bracket_group.number)),
    ex
      .select()
      .from(bracket_round)
      .where(eq(bracket_round.stage_id, stage.id))
      .orderBy(asc(bracket_round.group_id), asc(bracket_round.number)),
    ex
      .select()
      .from(bracket_match)
      .where(and(eq(bracket_match.stage_id, stage.id), eq(bracket_match.event_id, eventId)))
      .orderBy(asc(bracket_match.round_id), asc(bracket_match.number)),
    ex
      .select()
      .from(bracket_participant)
      .where(eq(bracket_participant.tournament_id, eventId))
      .orderBy(asc(bracket_participant.id)),
  ]);

  return {
    stage: mapTimestamp(stage) as unknown as Stage,
    groups: groups.map(mapTimestamp) as unknown as Group[],
    rounds: rounds.map(mapTimestamp) as unknown as Round[],
    matches: matches.map(mapMatchTimestamps) as unknown as Match[],
    participants: participants.map(mapTimestamp) as unknown as Array<Participant & { team_id: string | null }>,
  };
}

export async function getReadyMatchesByStageId(ex: Executor, stageId: number): Promise<Match[]> {
  const rows = await ex
    .select()
    .from(bracket_match)
    .where(and(eq(bracket_match.stage_id, stageId), eq(bracket_match.status, Status.Ready)))
    .orderBy(asc(bracket_match.round_id), asc(bracket_match.number));
  return rows.map(mapMatchTimestamps) as unknown as Match[];
}

export type MatchOpponent = { id?: number | null; position?: number; score?: number; result?: string } | null;

export interface BracketMatchForScoring {
  id: number;
  stage_id: number;
  group_id: number;
  status: number;
  round_id: number;
  number: number;
  lane_id: string | null;
  score_override_1: number | null;
  score_override_2: number | null;
  opponent1: { id?: number; score?: number } | null;
  opponent2: { id?: number; score?: number } | null;
  frames: Array<{
    id: string;
    frame_number: number;
    is_overtime: boolean;
    results: Array<{ id: string; event_player_id: string; putts_made: number; points_earned: number }>;
  }>;
}

export interface SingleBracketMatchForScoring extends BracketMatchForScoring {
  event_id: string;
}

export async function getMatchesForScoringByEvent(
  ex: Executor,
  eventId: string
): Promise<BracketMatchForScoring[]> {
  const matches = await ex
    .select({
      id: bracket_match.id,
      stage_id: bracket_match.stage_id,
      group_id: bracket_match.group_id,
      status: bracket_match.status,
      round_id: bracket_match.round_id,
      number: bracket_match.number,
      lane_id: bracket_match.lane_id,
      score_override_1: bracket_match.score_override_1,
      score_override_2: bracket_match.score_override_2,
      opponent1: bracket_match.opponent1,
      opponent2: bracket_match.opponent2,
    })
    .from(bracket_match)
    .where(
      and(
        eq(bracket_match.event_id, eventId),
        inArray(bracket_match.status, [Status.Ready, Status.Running]),
        isNotNull(bracket_match.lane_id)
      )
    );
  if (matches.length === 0) return [];

  const matchIds = matches.map((match) => match.id);
  const frames = await ex
    .select({
      id: match_frames.id,
      bracket_match_id: match_frames.bracket_match_id,
      frame_number: match_frames.frame_number,
      is_overtime: match_frames.is_overtime,
    })
    .from(match_frames)
    .where(inArray(match_frames.bracket_match_id, matchIds))
    .orderBy(asc(match_frames.frame_number));
  const results = await ex
    .select({
      id: frame_results.id,
      match_frame_id: frame_results.match_frame_id,
      event_player_id: frame_results.event_player_id,
      putts_made: frame_results.putts_made,
      points_earned: frame_results.points_earned,
    })
    .from(frame_results)
    .where(inArray(frame_results.bracket_match_id, matchIds));
  const resultsByFrame = new Map<string, typeof results>();
  for (const result of results) {
    const grouped = resultsByFrame.get(result.match_frame_id) ?? [];
    grouped.push(result);
    resultsByFrame.set(result.match_frame_id, grouped);
  }
  const framesByMatch = new Map<number, BracketMatchForScoring['frames']>();
  for (const frame of frames) {
    if (frame.bracket_match_id === null) continue;
    const grouped = framesByMatch.get(frame.bracket_match_id) ?? [];
    grouped.push({ ...frame, results: resultsByFrame.get(frame.id) ?? [] });
    framesByMatch.set(frame.bracket_match_id, grouped);
  }
  return matches.map((match) => ({
    ...match,
    opponent1: match.opponent1 as BracketMatchForScoring['opponent1'],
    opponent2: match.opponent2 as BracketMatchForScoring['opponent2'],
    frames: framesByMatch.get(match.id) ?? [],
  }));
}

export async function getMatchForScoringById(
  ex: Executor,
  bracketMatchId: number
): Promise<SingleBracketMatchForScoring | null> {
  const [match] = await ex
    .select({
      id: bracket_match.id,
      stage_id: bracket_match.stage_id,
      group_id: bracket_match.group_id,
      status: bracket_match.status,
      round_id: bracket_match.round_id,
      number: bracket_match.number,
      lane_id: bracket_match.lane_id,
      score_override_1: bracket_match.score_override_1,
      score_override_2: bracket_match.score_override_2,
      opponent1: bracket_match.opponent1,
      opponent2: bracket_match.opponent2,
      event_id: bracket_match.event_id,
    })
    .from(bracket_match)
    .where(eq(bracket_match.id, bracketMatchId));
  if (!match || !match.event_id) return null;
  const frames = await ex
    .select({ id: match_frames.id, frame_number: match_frames.frame_number, is_overtime: match_frames.is_overtime })
    .from(match_frames)
    .where(eq(match_frames.bracket_match_id, bracketMatchId))
    .orderBy(asc(match_frames.frame_number));
  const results = await getFrameResultsForMatch(ex, bracketMatchId);
  const byFrame = new Map<string, typeof results>();
  for (const result of results) {
    const grouped = byFrame.get(result.match_frame_id) ?? [];
    grouped.push(result);
    byFrame.set(result.match_frame_id, grouped);
  }
  return {
    ...match,
    event_id: match.event_id,
    opponent1: match.opponent1 as SingleBracketMatchForScoring['opponent1'],
    opponent2: match.opponent2 as SingleBracketMatchForScoring['opponent2'],
    frames: frames.map((frame) => ({ ...frame, results: byFrame.get(frame.id) ?? [] })),
  };
}

export interface MatchByIdAndEvent {
  id: number;
  status: number;
  event_id: string;
  lane_id: string | null;
  opponent1: { id: number | null } | null;
  opponent2: { id: number | null } | null;
}

export async function getMatchByIdAndEvent(
  ex: Executor,
  matchId: number,
  eventId: string
): Promise<MatchByIdAndEvent | null> {
  const [match] = await ex
    .select({
      id: bracket_match.id,
      status: bracket_match.status,
      event_id: bracket_match.event_id,
      lane_id: bracket_match.lane_id,
      opponent1: bracket_match.opponent1,
      opponent2: bracket_match.opponent2,
    })
    .from(bracket_match)
    .where(and(eq(bracket_match.id, matchId), eq(bracket_match.event_id, eventId)));
  if (!match || !match.event_id) return null;
  return {
    ...match,
    event_id: match.event_id,
    opponent1: match.opponent1 as MatchByIdAndEvent['opponent1'],
    opponent2: match.opponent2 as MatchByIdAndEvent['opponent2'],
  };
}

export async function startReadyMatch(ex: Executor, matchId: number, eventId: string): Promise<boolean> {
  const updated = await ex
    .update(bracket_match)
    .set({ status: Status.Running })
    .where(and(eq(bracket_match.id, matchId), eq(bracket_match.event_id, eventId), eq(bracket_match.status, Status.Ready)))
    .returning({ id: bracket_match.id });
  return updated.length > 0;
}

export async function getStageForEvent(
  ex: Executor,
  eventId: string
): Promise<{ id: number } | null> {
  const rows = await ex
    .select({ id: bracket_stage.id })
    .from(bracket_stage)
    .where(eq(bracket_stage.tournament_id, eventId))
    .limit(1);
  return rows[0] ?? null;
}

export async function getParticipantsForEvent(
  ex: Executor,
  eventId: string
): Promise<Array<{ id: number; team_id: string | null }>> {
  return ex
    .select({ id: bracket_participant.id, team_id: bracket_participant.team_id })
    .from(bracket_participant)
    .where(eq(bracket_participant.tournament_id, eventId))
    .orderBy(asc(bracket_participant.id));
}

export interface MatchGroupInfo {
  id: number;
  group_id: number;
  round_number: number;
  group_number: number;
}

export async function getMatchGroupInfo(ex: Executor, matchId: number): Promise<MatchGroupInfo | null> {
  const rows = await ex
    .select({
      id: bracket_match.id,
      group_id: bracket_match.group_id,
      round_number: bracket_round.number,
      group_number: bracket_group.number,
    })
    .from(bracket_match)
    .innerJoin(bracket_round, eq(bracket_round.id, bracket_match.round_id))
    .innerJoin(bracket_group, eq(bracket_group.id, bracket_round.group_id))
    .where(eq(bracket_match.id, matchId));
  return rows[0] ?? null;
}

/**
 * The grand-final reset match: the match in the second round of the final group.
 */
export async function getSecondGrandFinalMatch(
  ex: Executor,
  groupId: number
): Promise<{ id: number; status: number; lane_id: string | null } | null> {
  const rounds = await ex
    .select({ id: bracket_round.id })
    .from(bracket_round)
    .where(eq(bracket_round.group_id, groupId))
    .orderBy(asc(bracket_round.number));
  if (rounds.length < 2) return null;

  const rows = await ex
    .select({ id: bracket_match.id, status: bracket_match.status, lane_id: bracket_match.lane_id })
    .from(bracket_match)
    .where(eq(bracket_match.round_id, rounds[1].id))
    .limit(1);
  return rows[0] ?? null;
}

export async function updateMatchStatus(ex: Executor, matchId: number, status: number): Promise<void> {
  await ex.update(bracket_match).set({ status }).where(eq(bracket_match.id, matchId));
}

function mergeOpponent(stored: MatchOpponent, incoming: MatchOpponent | undefined): MatchOpponent {
  if (incoming == null) return stored;
  if ('id' in incoming && incoming.id == null) return { id: null };
  if ('id' in incoming && String(stored?.id ?? '') !== String(incoming.id)) return incoming;
  return { ...(stored ?? {}), ...incoming };
}

/**
 * Write a match's opponents and status with merge semantics (manual advance/remove
 * and reset rewrites): a null opponent leaves that slot unchanged; `{ id: null }`
 * empties it; a different id replaces the slot; the same id merges fields.
 * Callers hold the event lock.
 */
export async function mergeMatchOpponents(
  ex: Executor,
  match: { id: number; opponent1: unknown; opponent2: unknown },
  opponent1: MatchOpponent,
  opponent2: MatchOpponent,
  status: number
): Promise<void> {
  await writeMatchOpponents(ex, match.id, mergedMatchOpponents(match, opponent1, opponent2, status));
}

/**
 * The row `mergeMatchOpponents` would write, without writing it (merge semantics and
 * match write rules applied to `match`'s stored opponents).
 */
export function mergedMatchOpponents(
  match: { opponent1: unknown; opponent2: unknown },
  opponent1: MatchOpponent,
  opponent2: MatchOpponent,
  status: number
): { status: number; opponent1: MatchOpponent; opponent2: MatchOpponent } {
  const next = applyMatchWriteRules(match, {
    status,
    opponent1: mergeOpponent(match.opponent1 as MatchOpponent, opponent1),
    opponent2: mergeOpponent(match.opponent2 as MatchOpponent, opponent2),
  });
  return { status: next.status!, opponent1: next.opponent1 as MatchOpponent, opponent2: next.opponent2 as MatchOpponent };
}

/** Write a match's status and opponents as computed by `mergedMatchOpponents`. */
export async function writeMatchOpponents(
  ex: Executor,
  matchId: number,
  next: { status: number; opponent1: MatchOpponent; opponent2: MatchOpponent }
): Promise<void> {
  await ex
    .update(bracket_match)
    .set({
      status: next.status,
      opponent1: next.opponent1,
      opponent2: next.opponent2,
      updated_at: sql`clock_timestamp()`,
    })
    .where(eq(bracket_match.id, matchId));
}

/**
 * Empty every slot, drop lane assignments and set every match to Waiting.
 */
export async function clearAllMatchOpponents(ex: Executor, stageId: number): Promise<void> {
  // Losers' bracket feeds use position to distinguish the two incoming matches.
  const cleared = (slot: typeof bracket_match.opponent1 | typeof bracket_match.opponent2) =>
    sql`jsonb_strip_nulls(jsonb_build_object('position', ${slot}->'position')) || '{"id":null}'::jsonb`;
  await ex
    .update(bracket_match)
    .set({
      opponent1: cleared(bracket_match.opponent1),
      opponent2: cleared(bracket_match.opponent2),
      status: Status.Waiting,
      lane_id: null,
      lane_assigned_at: null,
      score_override_1: null,
      score_override_2: null,
      score_override_reason: null,
      score_override_by: null,
    })
    .where(eq(bracket_match.stage_id, stageId));
}

export async function getBracketResetContext(
  ex: Executor,
  eventId: string
): Promise<BracketResetContext | null> {
  const [stage] = await ex
    .select({ id: bracket_stage.id, type: bracket_stage.type, settings: bracket_stage.settings })
    .from(bracket_stage)
    .where(eq(bracket_stage.tournament_id, eventId))
    .limit(1);
  if (!stage) return null;

  const [groups, rounds, matches] = await Promise.all([
    ex
      .select({ id: bracket_group.id, number: bracket_group.number })
      .from(bracket_group)
      .where(eq(bracket_group.stage_id, stage.id))
      .orderBy(asc(bracket_group.number)),
    ex
      .select({ id: bracket_round.id, group_id: bracket_round.group_id, number: bracket_round.number })
      .from(bracket_round)
      .where(eq(bracket_round.stage_id, stage.id))
      .orderBy(asc(bracket_round.group_id), asc(bracket_round.number)),
    ex
      .select({
        id: bracket_match.id,
        stage_id: bracket_match.stage_id,
        group_id: bracket_match.group_id,
        round_id: bracket_match.round_id,
        number: bracket_match.number,
        status: bracket_match.status,
        opponent1: bracket_match.opponent1,
        opponent2: bracket_match.opponent2,
        lane_id: bracket_match.lane_id,
      })
      .from(bracket_match)
      .where(and(eq(bracket_match.event_id, eventId), eq(bracket_match.stage_id, stage.id)))
      .orderBy(asc(bracket_match.round_id), asc(bracket_match.number)),
  ]);

  return {
    stage: stage as BracketResetContextStage,
    groups,
    rounds,
    matches: matches as BracketResetContextMatch[],
  };
}

/**
 * Delete the frames of the given matches (frame_results cascade).
 */
export async function deleteMatchFrames(ex: Executor, matchIds: number[]): Promise<void> {
  if (matchIds.length === 0) return;
  await ex.delete(match_frames).where(inArray(match_frames.bracket_match_id, matchIds));
}

export async function getMatchesWithLanes(
  ex: Executor,
  matchIds: number[]
): Promise<Array<{ id: number; lane_id: string }>> {
  if (matchIds.length === 0) return [];
  const rows = await ex
    .select({ id: bracket_match.id, lane_id: bracket_match.lane_id })
    .from(bracket_match)
    .where(and(inArray(bracket_match.id, matchIds), isNotNull(bracket_match.lane_id)));
  return rows as Array<{ id: number; lane_id: string }>;
}

/**
 * Id of the final group (grand final) of the event's double-elimination stage.
 */
export async function getGrandFinalGroupId(ex: Executor, eventId: string, groupNumber: number): Promise<number | null> {
  const rows = await ex
    .select({ id: bracket_group.id })
    .from(bracket_group)
    .innerJoin(bracket_stage, eq(bracket_stage.id, bracket_group.stage_id))
    .where(and(eq(bracket_stage.tournament_id, eventId), eq(bracket_group.number, groupNumber)))
    .limit(1);
  return rows[0]?.id ?? null;
}

/**
 * Ids of the participant's matches that aren't finished (status below Completed), for
 * locking before a change to the team.
 */
export async function getUnfinishedMatchIdsForParticipant(
  ex: Executor,
  eventId: string,
  participantId: number
): Promise<number[]> {
  const rows = await ex
    .select({ id: bracket_match.id })
    .from(bracket_match)
    .where(
      and(
        eq(bracket_match.event_id, eventId),
        sql`${bracket_match.status} < ${Status.Completed}`,
        sql`(${bracket_match.opponent1}->>'id' = ${String(participantId)} or ${bracket_match.opponent2}->>'id' = ${String(participantId)})`
      )
    )
    .orderBy(asc(bracket_match.id));
  return rows.map((row) => row.id);
}

/** Ids of every match of the event, ascending (for locking them all). */
export async function getMatchIdsForEvent(ex: Executor, eventId: string): Promise<number[]> {
  const rows = await ex
    .select({ id: bracket_match.id })
    .from(bracket_match)
    .where(eq(bracket_match.event_id, eventId))
    .orderBy(asc(bracket_match.id));
  return rows.map((row) => row.id);
}

/** Add a bracket participant for one of the event's teams; returns its id. */
export async function insertParticipant(ex: Executor, eventId: string, name: string, teamId: string): Promise<number> {
  const [row] = await ex
    .insert(bracket_participant)
    .values({ tournament_id: eventId, name, team_id: teamId })
    .returning({ id: bracket_participant.id });
  return row.id;
}

/**
 * Write rebuilt match rows as given (structural `position` included).
 * Callers hold the event lock and the match locks.
 */
export async function rewriteMatches(
  ex: Executor,
  eventId: string,
  rows: ReadonlyArray<{ id: number; status: number; opponent1: MatchOpponent; opponent2: MatchOpponent }>
): Promise<void> {
  for (const row of rows) {
    await ex
      .update(bracket_match)
      .set({
        status: row.status,
        opponent1: row.opponent1,
        opponent2: row.opponent2,
        updated_at: sql`clock_timestamp()`,
      })
      .where(and(eq(bracket_match.id, row.id), eq(bracket_match.event_id, eventId)));
  }
}

export interface BracketProgressRows {
  groups: Array<{ id: number; number: number }>;
  rounds: Array<{ id: number; group_id: number; number: number }>;
  matches: Array<{ round_id: number; status: number; opponent1: unknown; opponent2: unknown }>;
}

/** Groups, rounds and matches of each event's bracket, enough to count matches played. */
export async function getBracketProgressRows(
  ex: Executor,
  eventIds: readonly string[]
): Promise<Map<string, BracketProgressRows>> {
  const byEvent = new Map<string, BracketProgressRows>();
  if (eventIds.length === 0) return byEvent;
  const stages = await ex
    .select({ id: bracket_stage.id, event_id: bracket_stage.tournament_id })
    .from(bracket_stage)
    .where(inArray(bracket_stage.tournament_id, [...eventIds]));
  if (stages.length === 0) return byEvent;
  const stageIds = stages.map((stage) => stage.id);
  const [groups, rounds, matches] = await Promise.all([
    ex.select({ id: bracket_group.id, stage_id: bracket_group.stage_id, number: bracket_group.number })
      .from(bracket_group).where(inArray(bracket_group.stage_id, stageIds)),
    ex.select({ id: bracket_round.id, stage_id: bracket_round.stage_id, group_id: bracket_round.group_id, number: bracket_round.number })
      .from(bracket_round).where(inArray(bracket_round.stage_id, stageIds)),
    ex.select({
      stage_id: bracket_match.stage_id,
      round_id: bracket_match.round_id,
      status: bracket_match.status,
      opponent1: bracket_match.opponent1,
      opponent2: bracket_match.opponent2,
    }).from(bracket_match).where(inArray(bracket_match.stage_id, stageIds)),
  ]);
  const eventOfStage = new Map(stages.map((stage) => [stage.id, stage.event_id]));
  const rowsFor = (stageId: number) => {
    const eventId = eventOfStage.get(stageId)!;
    let rows = byEvent.get(eventId);
    if (!rows) byEvent.set(eventId, (rows = { groups: [], rounds: [], matches: [] }));
    return rows;
  };
  for (const { stage_id, ...group } of groups) rowsFor(stage_id).groups.push(group);
  for (const { stage_id, ...round } of rounds) rowsFor(stage_id).rounds.push(round);
  for (const { stage_id, ...match } of matches) rowsFor(stage_id).matches.push(match);
  return byEvent;
}
