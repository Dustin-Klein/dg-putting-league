import 'server-only';
import { and, asc, count, desc, eq, inArray, lt, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Executor } from '@/lib/db/tx';
import { bracket_match, event_players, events, lanes, league_admins, league_player_settings, players, qualification_frames, qualification_rounds, team_member_substitutions, team_members, teams } from '@/lib/db/schema';
import { toIsoTimestamp, toNumber } from '@/lib/db/mappers';
import { BadRequestError, InternalError, NotFoundError } from '@/lib/errors';
import type { BracketFormat, EventLinkType, EventStatus, PayoutPlace, TeamAssignment } from '@/lib/types/event';
import type { EventPlayer, PaymentType } from '@/lib/types/player';
import type { Team, TeamSubstitution } from '@/lib/types/team';
import { listSubbedOutEventPlayerIds } from './team-repository.db';
import type { LeagueAdminRole } from './league-repository.db';

export interface EventData {
  id: string;
  league_id: string;
  event_date: string;
  status: EventStatus;
  lane_count: number;
  location: string | null;
  putt_distance_ft: number;
  bonus_point_enabled: boolean;
  qualification_round_enabled: boolean;
  bracket_frame_count: number;
  qualification_distance_ft: number | null;
  qualification_frame_count: number;
  double_grand_final: boolean;
  bracket_format: BracketFormat;
  third_place_match: boolean;
  entry_fee_per_player: number | null;
  admin_fees: number | null;
  admin_fee_per_player: number | null;
  payout_pool_override: number | null;
  payout_structure: PayoutPlace[] | null;
  team_size: number;
  team_assignment: TeamAssignment;
  parent_event_id: string | null;
  link_type: EventLinkType | null;
  handicap_enabled: boolean;
  created_at: string;
}

export interface EventWithPlayersData extends EventData {
  players: EventPlayer[];
  teams: Team[];
  substituted_out_ids?: string[];
  past_substitutions?: TeamSubstitution[];
}

export interface AccessCodeEvent {
  id: string;
  event_date: string;
  location: string | null;
  lane_count: number;
  bonus_point_enabled: boolean;
  bracket_frame_count: number;
  qualification_round_enabled: boolean;
  qualification_distance_ft: number | null;
  qualification_frame_count: number;
  team_size: number;
  team_assignment: TeamAssignment;
  status: EventStatus;
}

const eventSelection = {
  id: events.id,
  league_id: events.league_id,
  event_date: events.event_date,
  status: events.status,
  lane_count: events.lane_count,
  location: events.location,
  putt_distance_ft: events.putt_distance_ft,
  bonus_point_enabled: events.bonus_point_enabled,
  qualification_round_enabled: events.qualification_round_enabled,
  bracket_frame_count: events.bracket_frame_count,
  qualification_distance_ft: events.qualification_distance_ft,
  qualification_frame_count: events.qualification_frame_count,
  double_grand_final: events.double_grand_final,
  bracket_format: events.bracket_format,
  third_place_match: events.third_place_match,
  entry_fee_per_player: events.entry_fee_per_player,
  admin_fees: events.admin_fees,
  admin_fee_per_player: events.admin_fee_per_player,
  payout_pool_override: events.payout_pool_override,
  payout_structure: events.payout_structure,
  team_size: events.team_size,
  team_assignment: events.team_assignment,
  parent_event_id: events.parent_event_id,
  link_type: events.link_type,
  handicap_enabled: events.handicap_enabled,
  created_at: events.created_at,
};

type SelectedEventRow = {
  [K in keyof typeof eventSelection]: (typeof events.$inferSelect)[K];
};

function mapEvent(row: SelectedEventRow): EventData {
  return {
    ...row,
    qualification_distance_ft: toNumber(row.qualification_distance_ft),
    putt_distance_ft: toNumber(row.putt_distance_ft),
    entry_fee_per_player: toNumber(row.entry_fee_per_player),
    admin_fees: toNumber(row.admin_fees),
    admin_fee_per_player: toNumber(row.admin_fee_per_player),
    payout_pool_override: toNumber(row.payout_pool_override),
    payout_structure: row.payout_structure as PayoutPlace[] | null,
    created_at: toIsoTimestamp(row.created_at),
  };
}

export async function getEventWithPlayers(
  ex: Executor,
  eventId: string,
  opts: { includePaymentType?: boolean } = {}
): Promise<EventWithPlayersData> {
  const eventRows = await ex.select(eventSelection).from(events).where(eq(events.id, eventId)).limit(1);
  if (!eventRows[0]) throw new NotFoundError('Event not found');

  const playerSelection = {
      id: event_players.id,
      event_id: event_players.event_id,
      player_id: event_players.player_id,
      pool: event_players.pool,
      pfa_score: event_players.pfa_score,
      scoring_method: event_players.scoring_method,
      created_at: event_players.created_at,
      zone: event_players.zone,
      putt_distance_ft: event_players.putt_distance_ft,
      counts_toward_payout: event_players.counts_toward_payout,
      player_id_joined: players.id,
      full_name: players.full_name,
      nickname: players.nickname,
      player_created_at: players.created_at,
      default_pool: sql<'A' | 'B'>`coalesce(${league_player_settings.default_pool}, 'B')`,
      player_number: players.player_number,
      // Admin-only: payment and the handicap bookkeeping behind the public zone/distance.
      ...(opts.includePaymentType
        ? {
            payment_type: event_players.payment_type,
            exclude_from_handicap: event_players.exclude_from_handicap,
            handicap_note: event_players.handicap_note,
            distance_override: event_players.distance_override,
          }
        : {}),
    };
  const playerRows = await ex
    .select(playerSelection)
    .from(event_players)
    .innerJoin(players, eq(players.id, event_players.player_id))
    .innerJoin(events, eq(events.id, event_players.event_id))
    .leftJoin(league_player_settings, and(
      eq(league_player_settings.player_id, players.id),
      eq(league_player_settings.league_id, events.league_id)
    ))
    .where(eq(event_players.event_id, eventId));

  const eventPlayerById = new Map<string, EventPlayer>();
  for (const row of playerRows) {
    const eventPlayer = {
      id: row.id,
      event_id: row.event_id,
      player_id: row.player_id,
      ...(opts.includePaymentType
        ? {
            payment_type: (row.payment_type ?? null) as PaymentType | null,
            exclude_from_handicap: row.exclude_from_handicap,
            handicap_note: row.handicap_note ?? null,
            distance_override: row.distance_override,
          }
        : {}),
      pool: row.pool,
      zone: row.zone,
      putt_distance_ft: toNumber(row.putt_distance_ft),
      counts_toward_payout: row.counts_toward_payout,
      pfa_score: toNumber(row.pfa_score),
      scoring_method: row.scoring_method as EventPlayer['scoring_method'],
      created_at: toIsoTimestamp(row.created_at),
      player: {
        id: row.player_id_joined,
        full_name: row.full_name,
        nickname: row.nickname,
        created_at: toIsoTimestamp(row.player_created_at),
        default_pool: row.default_pool,
        player_number: row.player_number,
      },
    } as EventPlayer;
    eventPlayerById.set(eventPlayer.id, eventPlayer);
  }

  const teamRows = await ex
    .select({
      id: teams.id,
      event_id: teams.event_id,
      seed: teams.seed,
      pool_combo: teams.pool_combo,
      created_at: teams.created_at,
      member_team_id: team_members.team_id,
      event_player_id: team_members.event_player_id,
      slot: team_members.slot,
      joined_at: team_members.joined_at,
    })
    .from(teams)
    .leftJoin(team_members, eq(team_members.team_id, teams.id))
    .where(eq(teams.event_id, eventId))
    .orderBy(asc(teams.seed), asc(team_members.slot));

  const teamsById = new Map<string, Team>();
  for (const row of teamRows) {
    let team = teamsById.get(row.id);
    if (!team) {
      team = {
        id: row.id,
        event_id: row.event_id,
        seed: row.seed,
        pool_combo: row.pool_combo,
        created_at: toIsoTimestamp(row.created_at),
        team_members: [],
      } as Team;
      teamsById.set(row.id, team);
    }
    if (row.event_player_id && row.member_team_id && row.slot !== null && row.joined_at) {
      const eventPlayer = eventPlayerById.get(row.event_player_id);
      if (!eventPlayer) throw new InternalError('Team member references an event player outside the event');
      team.team_members.push({
        team_id: row.member_team_id,
        event_player_id: row.event_player_id,
        slot: row.slot,
        joined_at: toIsoTimestamp(row.joined_at),
        event_player: eventPlayer,
      });
    }
  }

  const pastSubstitutions: TeamSubstitution[] = [];
  if (teamsById.size > 0) {
    const substitutions = await ex
      .select({
        team_id: team_member_substitutions.team_id,
        slot: team_member_substitutions.slot,
        out_player_id: team_member_substitutions.out_player_id,
        out_player_name: players.full_name,
        in_event_player_id: team_member_substitutions.in_event_player_id,
        reason: team_member_substitutions.reason,
        created_at: team_member_substitutions.created_at,
      })
      .from(team_member_substitutions)
      .innerJoin(players, eq(players.id, team_member_substitutions.out_player_id))
      .where(eq(team_member_substitutions.event_id, eventId))
      .orderBy(asc(team_member_substitutions.created_at));
    for (const { team_id, created_at, reason, out_player_id, ...rest } of substitutions) {
      const team = team_id === null ? undefined : teamsById.get(team_id);
      // Admin-only: who was substituted out by id, and rows left behind by a reopen or a removed entry.
      if (!opts.includePaymentType && (!team || rest.in_event_player_id === null)) continue;
      (team ? (team.substitutions ??= []) : pastSubstitutions).push({
        ...rest,
        ...(opts.includePaymentType ? { out_player_id } : {}),
        reason: reason as NonNullable<Team['substitutions']>[number]['reason'],
        created_at: toIsoTimestamp(created_at),
      });
    }
  }

  return {
    ...mapEvent(eventRows[0]),
    ...(opts.includePaymentType && eventRows[0].status === 'pre-bracket'
      ? { substituted_out_ids: await listSubbedOutEventPlayerIds(ex, eventId) }
      : {}),
    players: [...eventPlayerById.values()],
    teams: [...teamsById.values()],
    ...(pastSubstitutions.length > 0 ? { past_substitutions: pastSubstitutions } : {}),
  };
}

export async function getEventById(ex: Executor, eventId: string): Promise<EventData | null> {
  const rows = await ex.select(eventSelection).from(events).where(eq(events.id, eventId)).limit(1);
  return rows[0] ? mapEvent(rows[0]) : null;
}

export async function getEventLeagueId(ex: Executor, eventId: string): Promise<string | null> {
  const rows = await ex.select({ league_id: events.league_id }).from(events).where(eq(events.id, eventId)).limit(1);
  return rows[0]?.league_id ?? null;
}

export async function listLeagueEventIds(ex: Executor, leagueId: string) {
  const rows = await ex.select({ id: events.id }).from(events).where(eq(events.league_id, leagueId));
  return rows.map(row => row.id);
}

/** Called after acquiring the corresponding event advisory locks. */
export async function lockEventRows(ex: Executor, ids: string[]) {
  return ex.select({
    id: events.id, league_id: events.league_id, parent_event_id: events.parent_event_id, link_type: events.link_type,
    event_date: events.event_date, location: events.location, status: events.status,
  }).from(events).where(inArray(events.id, ids)).orderBy(asc(events.id)).for('update');
}

/** Acquire cascade targets in the same order as score and lane writes. */
export async function lockEventMatchesAndLanes(ex: Executor, ids: string[]) {
  if (!ids.length) return;
  await ex.select({ id: bracket_match.id }).from(bracket_match)
    .where(inArray(bracket_match.event_id, ids)).orderBy(asc(bracket_match.id)).for('update');
  await ex.select({ id: lanes.id }).from(lanes)
    .where(inArray(lanes.event_id, ids)).orderBy(asc(lanes.id)).for('update');
}

export type EventWithCounts = EventData & { participant_count: number; paid_count: number };

export async function getEventsByLeagueId(ex: Executor, leagueId: string): Promise<EventWithCounts[]> {
  return getEventsByLeagueIds(ex, [leagueId]);
}

/** Events of every listed league, newest first, with player and paid counts, in two queries. */
export async function getEventsByLeagueIds(ex: Executor, leagueIds: readonly string[]): Promise<EventWithCounts[]> {
  if (leagueIds.length === 0) return [];
  const inLeagues = inArray(events.league_id, [...leagueIds]);
  const [eventRows, countRows] = await Promise.all([
    ex.select(eventSelection).from(events).where(inLeagues).orderBy(desc(events.event_date)),
    ex.select({
      event_id: event_players.event_id,
      participant_count: count(event_players.id),
      paid_count: count(event_players.payment_type),
    })
      .from(event_players)
      .innerJoin(events, eq(events.id, event_players.event_id))
      .where(inLeagues)
      .groupBy(event_players.event_id),
  ]);
  const counts = new Map(countRows.map((row) => [row.event_id, row]));
  return eventRows.map((row) => ({
    ...mapEvent(row),
    participant_count: Number(counts.get(row.id)?.participant_count ?? 0),
    paid_count: Number(counts.get(row.id)?.paid_count ?? 0),
  }));
}

function normalizeEventPatch(data: Record<string, unknown>): typeof events.$inferInsert {
  const patch = { ...data };
  for (const key of ['putt_distance_ft', 'entry_fee_per_player', 'admin_fees', 'admin_fee_per_player', 'payout_pool_override']) {
    const value = patch[key];
    if (typeof value === 'number') patch[key] = String(value);
  }
  return patch as typeof events.$inferInsert;
}

export async function updateEvent(ex: Executor, eventId: string, data: Record<string, unknown>): Promise<EventData> {
  const rows = await ex.update(events).set(normalizeEventPatch(data)).where(eq(events.id, eventId)).returning(eventSelection);
  if (!rows[0]) throw new InternalError('Failed to update event');
  return mapEvent(rows[0]);
}

export async function deleteEvent(ex: Executor, eventId: string): Promise<void> {
  const rows = await ex.delete(events).where(eq(events.id, eventId)).returning({ id: events.id });
  if (rows.length === 0) throw new NotFoundError('Event not found or you do not have permission to delete it');
}

export async function getQualificationRound(ex: Executor, eventId: string): Promise<{ frame_count: number } | null> {
  const rows = await ex.select({ frame_count: qualification_rounds.frame_count })
    .from(qualification_rounds).where(eq(qualification_rounds.event_id, eventId)).limit(1);
  return rows[0] ?? null;
}

export async function getQualificationFrameCounts(ex: Executor, eventId: string): Promise<Record<string, number>> {
  const rows = await ex.select({ event_player_id: qualification_frames.event_player_id, frame_count: count() })
    .from(qualification_frames).where(eq(qualification_frames.event_id, eventId)).groupBy(qualification_frames.event_player_id);
  return Object.fromEntries(rows.map((row) => [row.event_player_id, Number(row.frame_count)]));
}

export async function getEventScoringConfig(
  ex: Executor,
  eventId: string
): Promise<{ status: EventStatus; bonus_point_enabled: boolean } | null> {
  const rows = await ex.select({ status: events.status, bonus_point_enabled: events.bonus_point_enabled })
    .from(events).where(eq(events.id, eventId)).limit(1);
  return rows[0] ?? null;
}

export async function getEventAccessCode(ex: Executor, eventId: string): Promise<string | null> {
  const rows = await ex.select({ access_code: events.access_code }).from(events).where(eq(events.id, eventId)).limit(1);
  return rows[0]?.access_code ?? null;
}

/**
 * Entries whose player has no entry in an earlier-dated event of the same league. Linked
 * events share their parent's date, so a first-timer is new at both.
 */
export async function getNewEventPlayerIds(ex: Executor, eventId: string, onlyIds?: string[]): Promise<string[]> {
  const thisEvent = alias(events, 'new_check_event');
  const priorEvent = alias(events, 'new_check_prior_event');
  const priorEntry = alias(event_players, 'new_check_prior_entry');
  const rows = await ex
    .select({ id: event_players.id })
    .from(event_players)
    .innerJoin(thisEvent, eq(thisEvent.id, event_players.event_id))
    .where(and(
      eq(event_players.event_id, eventId),
      onlyIds ? inArray(event_players.id, onlyIds) : undefined,
      notExists(ex
        .select({ one: sql`1` })
        .from(priorEntry)
        .innerJoin(priorEvent, eq(priorEvent.id, priorEntry.event_id))
        .where(and(
          eq(priorEntry.player_id, event_players.player_id),
          eq(priorEvent.league_id, thisEvent.league_id),
          lt(priorEvent.event_date, thisEvent.event_date),
        ))),
    ));
  return rows.map((row) => row.id);
}

export async function isAccessCodeUnique(ex: Executor, accessCode: string): Promise<boolean> {
  const rows = await ex.select({ id: events.id }).from(events).where(eq(events.access_code, accessCode)).limit(1);
  return rows.length === 0;
}

export interface CreateEventData {
  league_id: string;
  event_date: string;
  location: string | null;
  lane_count: number;
  putt_distance_ft: number;
  qualification_distance_ft?: number | null;
  access_code: string;
  qualification_round_enabled: boolean;
  bracket_frame_count: number;
  qualification_frame_count: number;
  double_grand_final?: boolean;
  bracket_format?: BracketFormat;
  third_place_match?: boolean;
  entry_fee_per_player?: number | null;
  admin_fees?: number | null;
  admin_fee_per_player?: number | null;
  team_size?: number;
  team_assignment?: TeamAssignment;
  parent_event_id?: string;
  link_type?: EventLinkType;
  handicap_enabled?: boolean;
  status: EventStatus;
}

export async function createEvent(ex: Executor, data: CreateEventData): Promise<EventData> {
  const rows = await ex.insert(events).values({
    ...data,
    putt_distance_ft: String(data.putt_distance_ft),
    qualification_distance_ft: data.qualification_distance_ft == null ? null : String(data.qualification_distance_ft),
    entry_fee_per_player: data.entry_fee_per_player == null ? null : String(data.entry_fee_per_player),
    admin_fees: data.admin_fees == null ? null : String(data.admin_fees),
    admin_fee_per_player: data.admin_fee_per_player == null ? null : String(data.admin_fee_per_player),
    payout_pool_override: null,
  }).onConflictDoNothing({ target: events.access_code }).returning(eventSelection);
  // The preflight uniqueness check can race another creation. Let Postgres decide
  // atomically, and report the same client error when that request won the code.
  if (!rows[0]) throw new BadRequestError('An event with this access code already exists');
  return mapEvent(rows[0]);
}

/**
 * Enter the source event's players into the destination event, putting from
 * `puttDistanceFt` (the destination's event distance; a handicap event's entries are
 * then snapshotted to their zones).
 */
export async function copyEventPlayers(
  ex: Executor,
  sourceEventId: string,
  destinationEventId: string,
  puttDistanceFt: number
): Promise<void> {
  const rows = await ex.select({ player_id: event_players.player_id }).from(event_players)
    .where(eq(event_players.event_id, sourceEventId));
  if (rows.length > 0) {
    await ex.insert(event_players).values(rows.map(({ player_id }) => ({
      event_id: destinationEventId,
      player_id,
      putt_distance_ft: String(puttDistanceFt),
    })));
  }
}

export interface EventLink {
  id: string;
  league_id: string;
  status: EventStatus;
  parent_event_id: string | null;
  link_type: EventLinkType | null;
}

/** The fields that decide whether an event can be (or have) a linked event. */
export async function getEventLink(
  ex: Executor,
  eventId: string,
  opts: { lock?: 'share' | 'update' } = {}
): Promise<EventLink | null> {
  const query = ex.select({
    id: events.id,
    league_id: events.league_id,
    status: events.status,
    parent_event_id: events.parent_event_id,
    link_type: events.link_type,
  }).from(events).where(eq(events.id, eventId));
  const rows = opts.lock ? await query.for(opts.lock) : await query;
  return rows[0] ?? null;
}

/** The parent's second-chance event, if one was created. */
export async function getSecondChanceChild(
  ex: Executor,
  parentEventId: string
): Promise<{ id: string; status: EventStatus; event_date: string } | null> {
  const [row] = await ex
    .select({
      id: events.id,
      status: events.status,
      event_date: events.event_date,
    })
    .from(events)
    .where(and(eq(events.parent_event_id, parentEventId), eq(events.link_type, 'second_chance')))
    .limit(1);
  return row ?? null;
}

/** Events linked to `parentEventId`, ordered by id (the cross-event lock order). */
export async function getChildEvents(
  ex: Executor,
  parentEventId: string,
  opts: { lock?: 'update' } = {}
): Promise<Array<{ id: string; status: EventStatus }>> {
  const query = ex.select({ id: events.id, status: events.status }).from(events)
    .where(eq(events.parent_event_id, parentEventId)).orderBy(asc(events.id));
  return opts.lock ? query.for(opts.lock) : query;
}

export async function getEventBracketFrameCount(ex: Executor, eventId: string): Promise<number | null> {
  const rows = await ex.select({ bracket_frame_count: events.bracket_frame_count })
    .from(events).where(eq(events.id, eventId)).limit(1);
  return rows[0]?.bracket_frame_count ?? null;
}

export async function updateEventPayouts(
  ex: Executor,
  eventId: string,
  payoutStructure: PayoutPlace[] | null,
  payoutPoolOverride?: number | null
): Promise<void> {
  await ex.update(events).set({
    payout_structure: payoutStructure,
    ...(payoutPoolOverride !== undefined
      ? { payout_pool_override: payoutPoolOverride === null ? null : String(payoutPoolOverride) }
      : {}),
  }).where(eq(events.id, eventId));
}

/** Get the event an access code belongs to. The code must already be normalized. */
export async function getEventByAccessCode(ex: Executor, accessCode: string): Promise<AccessCodeEvent | null> {
  const [row] = await ex.select({
    id: events.id,
    event_date: events.event_date,
    location: events.location,
    lane_count: events.lane_count,
    bonus_point_enabled: events.bonus_point_enabled,
    bracket_frame_count: events.bracket_frame_count,
    qualification_round_enabled: events.qualification_round_enabled,
    qualification_distance_ft: events.qualification_distance_ft,
    team_size: events.team_size,
    team_assignment: events.team_assignment,
    qualification_frame_count: events.qualification_frame_count,
    status: events.status,
  }).from(events).where(eq(events.access_code, accessCode)).limit(1);
  return row ? { ...row, qualification_distance_ft: toNumber(row.qualification_distance_ft) } : null;
}

export interface EventBracketConfig {
  id: string;
  league_id: string;
  status: EventStatus;
  bonus_point_enabled: boolean;
  bracket_frame_count: number;
  double_grand_final: boolean;
  bracket_format: BracketFormat;
  third_place_match: boolean;
  lane_count: number;
  team_size: number;
  team_assignment: TeamAssignment;
  link_type: EventLinkType | null;
  putt_distance_ft: number;
}

export async function getEventBracketConfig(
  ex: Executor,
  eventId: string,
  opts: { lock?: 'share' | 'update' } = {}
): Promise<EventBracketConfig | null> {
  const query = ex.select({
    id: events.id,
    league_id: events.league_id,
    status: events.status,
    bonus_point_enabled: events.bonus_point_enabled,
    bracket_frame_count: events.bracket_frame_count,
    double_grand_final: events.double_grand_final,
    bracket_format: events.bracket_format,
    third_place_match: events.third_place_match,
    lane_count: events.lane_count,
    team_size: events.team_size,
    team_assignment: events.team_assignment,
    link_type: events.link_type,
    putt_distance_ft: events.putt_distance_ft,
  }).from(events).where(eq(events.id, eventId));
  const rows = opts.lock ? await query.for(opts.lock) : await query;
  return rows[0] ? { ...rows[0], putt_distance_ft: toNumber(rows[0].putt_distance_ft) } : null;
}

/** Set the status; `clearReopenedTeamDraft` drops the kept teams in the same statement. */
export async function setEventStatus(
  ex: Executor,
  eventId: string,
  status: EventStatus,
  opts: { clearReopenedTeamDraft?: boolean } = {}
): Promise<void> {
  await ex
    .update(events)
    .set({ status, ...(opts.clearReopenedTeamDraft ? { reopened_team_draft: null } : {}) })
    .where(eq(events.id, eventId));
}

export async function updateEventSettings(
  ex: Executor,
  eventId: string,
  patch: {
    status?: EventStatus;
    double_grand_final?: boolean;
    bracket_format?: BracketFormat;
    third_place_match?: boolean;
    team_size?: number;
    team_assignment?: TeamAssignment;
  }
): Promise<void> {
  if (Object.keys(patch).length > 0) await ex.update(events).set(patch).where(eq(events.id, eventId));
}

export interface EventAccess {
  id: string;
  league_id: string;
  status: EventStatus;
  qualification_round_enabled: boolean;
  admin_role: LeagueAdminRole | null;
}

export async function getEventAccess(ex: Executor, eventId: string, userId: string | null): Promise<EventAccess | null> {
  const rows = await ex.select({
    id: events.id,
    league_id: events.league_id,
    status: events.status,
    qualification_round_enabled: events.qualification_round_enabled,
    admin_role: league_admins.role,
  }).from(events).leftJoin(
    league_admins,
    and(eq(league_admins.league_id, events.league_id), userId === null ? sql`false` : eq(league_admins.user_id, userId))
  ).where(eq(events.id, eventId)).limit(1);
  return rows[0] ?? null;
}

/** Teams kept from before registration was reopened (see reopenRegistration). */
export interface ReopenedTeamDraft {
  seed: number;
  members: Array<{ event_player_id: string; slot: number; pool: 'A' | 'B' | null }>;
}

export async function getReopenedTeamDraft(ex: Executor, eventId: string): Promise<ReopenedTeamDraft[] | null> {
  const [row] = await ex.select({ draft: events.reopened_team_draft }).from(events).where(eq(events.id, eventId)).limit(1);
  return (row?.draft as ReopenedTeamDraft[] | null) ?? null;
}

export async function setReopenedTeamDraft(ex: Executor, eventId: string, draft: ReopenedTeamDraft[] | null): Promise<void> {
  await ex.update(events).set({ reopened_team_draft: draft }).where(eq(events.id, eventId));
}
