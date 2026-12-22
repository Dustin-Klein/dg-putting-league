import 'server-only';
import { eligibleRoster } from '@/lib/utils/roster-check';
import { redirect } from 'next/navigation';
import { EventWithDetails, PayoutPlace, type MatchProgress, type TeamAssignment } from '@/lib/types/event';
import { matchProgress } from '@/lib/utils/event-progress';
import {
  DEFAULT_BRACKET_FORMAT_SETTINGS,
  isGrandFinalGroup,
  resolveBracketFormatSettings,
  stageFormat,
  type BracketFormat,
  type BracketFormatSettings,
} from '@/lib/brackets/format';
import type { TeamPreview } from '@/lib/types/team';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '@/lib/errors';
import { authorizeEventAdmin, authorizeEventView, authorizeLeagueAdmin } from '@/lib/services/auth';
import { normalizeAccessCode, ACCESS_CODE_MIN_LENGTH } from '@/lib/utils/access-code';
import {
  assignPoolsFromScores,
  computePlayerScoresDb,
  type PlayerScore,
} from '@/lib/services/event-player';
import {
  computeTeamPairings,
  teamFormatError,
  teamSizeShortfallMessage,
  UnevenDrawError,
  usesPools,
  type TeamFormat,
} from '@/lib/services/team';
import {
  archiveGrandFinalResetMatchTx,
  createBracketTx,
  restoreGrandFinalResetMatchTx,
} from '@/lib/services/bracket';
import { autoAssignLanesTx, lendLanesTx, returnAllLanesTx } from '@/lib/services/lane';
import { setFreeNightsReleased } from '@/lib/repositories/billing-repository.db';
import { coverNewNightTx } from '@/lib/services/billing/entitlements';
import { lockEvent, lockEvents, lockLeagueHandicap, withTransaction, type Executor, type Tx } from '@/lib/db/tx';
import { saveDeletionCopy } from '@/lib/repositories/deletion-copy-repository.db';
import { getLeagueById } from '@/lib/repositories/league-repository.db';
import * as eventDb from '@/lib/repositories/event-repository.db';
import * as eventPlayerDb from '@/lib/repositories/event-player-repository.db';
import * as teamDb from '@/lib/repositories/team-repository.db';
import * as laneDb from '@/lib/repositories/lane-repository.db';
import * as bracketDb from '@/lib/repositories/bracket-repository.db';
import * as eventPlacementDb from '@/lib/repositories/event-placement-repository.db';
import * as frameDb from '@/lib/repositories/frame-repository.db';
import * as handicapDb from '@/lib/repositories/handicap-repository.db';
import { evaluateEventHandicaps } from '@/lib/services/handicap/evaluate';
import { refreshEntrySnapshots } from '@/lib/services/handicap/snapshot';
import type { EvaluationSummary } from '@/lib/types/handicap';
import { getDefaultPayoutStructure, calculatePayouts, PayoutBreakdown } from './payout-calculator';
import { logger } from '@/lib/utils/logger';
import { BRACKET_NOT_DECIDED_MESSAGE } from '@/lib/constants/event';
import {
  computeEventPlacements,
  isBracketDecided,
  isSingleEliminationDecided,
  playedFormat,
  type PlacementMatch,
  type PlacementOpponent,
} from './placements';
import { eligibleSecondChancePlayerIds } from './second-chance';
import {
  assertRosterCurrent,
  keptTeamPreview,
  resolvePoolAssignments,
  validatePoolPairing,
  validateTeamComposition,
  type ProvidedPoolAssignment,
  type ProvidedTeamPairing,
} from './preview';

function isUniqueViolation(error: unknown, constraint: string): boolean {
  const pgError = (error as { cause?: unknown })?.cause ?? error;
  return (pgError as { code?: string })?.code === '23505'
    && (pgError as { constraint_name?: string })?.constraint_name === constraint;
}

const SECOND_CHANCE_BRACKET_FORMAT: BracketFormatSettings = {
  bracket_format: 'single_elimination',
  double_grand_final: false,
  third_place_match: false,
};

function bracketFormatSettingsOrThrow(
  current: BracketFormatSettings,
  patch: Partial<BracketFormatSettings>
): BracketFormatSettings {
  const resolved = resolveBracketFormatSettings(current, patch);
  if ('error' in resolved) throw new BadRequestError(resolved.error);
  return resolved;
}

/**
 * Ensure the current user is an admin of the event's league.
 * Returns the authenticated user and direct Postgres connection for this event.
 */
export async function requireEventAdmin(eventId: string) {
  const { user, pg } = await authorizeEventAdmin(eventId);
  return { pg, user };
}

/**
 * Get event with players (with redirect on missing eventId).
 * Admins of the event's league get admin-only fields (payment_type); public
 * viewers get the same fields the event SELECT policy exposed before this port.
 */
export async function getEventWithPlayers(eventId: string) {
  if (!eventId) {
    logger.warn('getEventWithPlayers called without an eventId');
    redirect('/admin/leagues');
  }

  const { pg, isAdmin } = await authorizeEventView(eventId, 'event');
  return eventDb.getEventWithPlayers(pg, eventId, { includePaymentType: isAdmin }) as Promise<EventWithDetails>;
}

/**
 * Get event with players for display. The access code is included only when the
 * current user is an admin of the event's league; otherwise it is null.
 * `viewer_is_admin` saves the client a separate permission check.
 */
export async function getEventForViewer(eventId: string): Promise<EventWithDetails> {
  const { pg, isAdmin } = await authorizeEventView(eventId, 'event');
  const [event, accessCode, keptDraft, newIds] = await Promise.all([
    eventDb.getEventWithPlayers(pg, eventId, { includePaymentType: isAdmin }) as Promise<EventWithDetails>,
    isAdmin ? eventDb.getEventAccessCode(pg, eventId) : Promise.resolve(null),
    isAdmin ? eventDb.getReopenedTeamDraft(pg, eventId) : Promise.resolve(null),
    isAdmin ? eventDb.getNewEventPlayerIds(pg, eventId) : Promise.resolve(null),
  ]);

  const kept_teams = keptDraft && event.status === 'pre-bracket'
    ? keptDraft.map((team) => team.members.map((member) => member.event_player_id))
    : null;
  const isNew = newIds ? new Set(newIds) : null;
  const players = isNew ? event.players.map((player) => ({ ...player, is_new: isNew.has(player.id) })) : event.players;
  return { ...event, players, access_code: accessCode, viewer_is_admin: isAdmin, kept_teams };
}

export type AdminLeagueEvent = eventDb.EventData & {
  participant_count: number;
  paid_count: number;
  borrowed_lane_labels: string[];
  match_progress: MatchProgress | null;
};

/** A league's events for its admins, with live bracket progress and lanes lent to second chances. */
export async function getEventsByLeagueId(leagueId: string): Promise<AdminLeagueEvent[]> {
  const { pg } = await authorizeLeagueAdmin(leagueId);
  const events = await eventDb.getEventsByLeagueId(pg, leagueId);
  const live = events.filter((event) => event.status === 'bracket').map((event) => event.id);
  const secondChances = events
    .filter((event) => event.link_type === 'second_chance' && event.status !== 'completed')
    .map((event) => event.id);
  const [progress, borrowed] = await Promise.all([
    bracketDb.getBracketProgressRows(pg, live),
    laneDb.getBorrowedLaneLabels(pg, secondChances),
  ]);
  return events.map((event) => {
    const rows = progress.get(event.id);
    return {
      ...event,
      borrowed_lane_labels: borrowed.get(event.id) ?? [],
      match_progress: rows ? matchProgress(rows, event.double_grand_final) : null,
    };
  });
}

/** Normalize an access code for a new event and check it is unused (across all leagues). */
async function normalizeNewAccessCode(ex: Executor, rawAccessCode: string): Promise<string> {
  const accessCode = normalizeAccessCode(rawAccessCode);
  if (accessCode.length < ACCESS_CODE_MIN_LENGTH) {
    throw new BadRequestError(`Access code must be at least ${ACCESS_CODE_MIN_LENGTH} characters`);
  }
  const isUnique = await eventDb.isAccessCodeUnique(ex, accessCode);
  if (!isUnique) {
    throw new BadRequestError('An event with this access code already exists');
  }
  return accessCode;
}

/**
 * Create a new event with validation
 */
export async function createEvent(data: {
  league_id: string;
  event_date: string;
  location: string | null;
  lane_count: number;
  putt_distance_ft: number;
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
  copy_players_from_event_id?: string;
  /** Omitted: follow the league. false: one distance for everyone in a handicap league. */
  handicap_enabled?: boolean;
}) {
  // 1. Auth check
  const { user, pg } = await authorizeLeagueAdmin(data.league_id);

  const formatError = teamFormatError({
    teamSize: data.team_size ?? 2,
    teamAssignment: data.team_assignment ?? 'random_pairing',
  });
  if (formatError) {
    throw new BadRequestError(formatError);
  }
  const bracketSettings = bracketFormatSettingsOrThrow(DEFAULT_BRACKET_FORMAT_SETTINGS, data);

  // 2. Normalize and check access code uniqueness (across all leagues)
  const accessCode = await normalizeNewAccessCode(pg, data.access_code);

  // 3. Format date — data.event_date is already YYYY-MM-DD from the form
  const formattedDate = data.event_date;

  const { copy_players_from_event_id, entry_fee_per_player, admin_fees, admin_fee_per_player, handicap_enabled, ...eventData } = data;

  let attemptedEventId: string | undefined;
  let newEvent: eventDb.EventData;
  try {
    newEvent = await withTransaction(pg, async (tx) => {
      if (copy_players_from_event_id) {
        const sourceLeagueId = await eventDb.getEventLeagueId(tx, copy_players_from_event_id);
        if (sourceLeagueId !== data.league_id) {
          throw new BadRequestError('Source event must belong to the same league');
        }
      }

      // Handicaps are snapshotted from the league: changing the league setting later
      // doesn't change an event that was set up (and maybe played) under it. The lock
      // keeps the flag and the ladder from straddling a concurrent settings change.
      await lockLeagueHandicap(tx, data.league_id);
      const handicap = await handicapDb.getLeagueHandicapSettings(tx, data.league_id);
      const leagueHandicaps = handicap?.settings.enabled ?? false;
      if (handicap_enabled && !leagueHandicaps) {
        throw new BadRequestError('This league does not use distance handicaps');
      }
      const handicapEnabled = leagueHandicaps && handicap_enabled !== false;
      const created = await eventDb.createEvent(tx, {
        ...eventData,
        ...bracketSettings,
        access_code: accessCode,
        event_date: formattedDate,
        entry_fee_per_player: entry_fee_per_player ?? null,
        admin_fees: admin_fees ?? null,
        admin_fee_per_player: admin_fee_per_player ?? null,
        handicap_enabled: handicapEnabled,
        status: 'created',
      });
      attemptedEventId = created.id;
      if (handicapEnabled) {
        // Tonight's distances start from the league ladder; organizers adjust from there.
        await handicapDb.replaceEventZoneDistances(tx, created.id, await handicapDb.getLeagueZones(tx, data.league_id));
      }
      if (copy_players_from_event_id) {
        await eventDb.copyEventPlayers(tx, copy_players_from_event_id, created.id, created.putt_distance_ft);
        await refreshEntrySnapshots(tx, created.id);
      }
      await coverNewNightTx(tx, created);
      return created;
    });
  } catch (error) {
    logger.error('Event creation failed', {
      userId: user.id,
      action: 'create_event',
      eventId: attemptedEventId,
      leagueId: data.league_id,
      adminFees: admin_fees ?? null,
      entryFee: entry_fee_per_player ?? null,
      outcome: 'failure',
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }

  logger.info('Event created successfully', {
    userId: user.id,
    action: 'create_event',
    eventId: newEvent.id,
    leagueId: data.league_id,
    adminFees: admin_fees ?? null,
    entryFee: entry_fee_per_player ?? null,
    outcome: 'success',
  });

  return newEvent;
}

export interface CreateSecondChanceEventInput {
  access_code: string;
  /** Main-event lanes to lend it now; a lane in use moves once its match is done. */
  lane_ids?: string[];
  /**
   * Zones or one distance. Omitted: like the parent. Zones copy tonight's distances
   * from a zones parent, or start from the league ladder.
   */
  handicap_enabled?: boolean;
  /** Omitted settings are taken from the parent event. */
  event_date?: string;
  location?: string | null;
  lane_count?: number;
  putt_distance_ft?: number;
  bracket_frame_count?: number;
  double_grand_final?: boolean;
  bracket_format?: BracketFormat;
  third_place_match?: boolean;
  entry_fee_per_player?: number | null;
  admin_fees?: number | null;
  admin_fee_per_player?: number | null;
}

/**
 * Create a singles second-chance event linked to an event in bracket play or completed.
 * It starts with no players: the organizer enters knocked-out players one at a time with
 * syncSecondChancePlayers. Single elimination unless the input says otherwise. One per event.
 *
 * Links are one level deep: a linked event can't have linked events of its own. No
 * CHECK can see the parent row, so this is the only place that rule is enforced.
 */
export async function createSecondChanceEvent(
  parentEventId: string,
  input: CreateSecondChanceEventInput
): Promise<eventDb.EventData> {
  const { user, pg } = await requireEventAdmin(parentEventId);
  const accessCode = await normalizeNewAccessCode(pg, input.access_code);

  let child: eventDb.EventData;
  try {
    child = await withTransaction(pg, async (tx) => {
      // Holding the parent's lock and row keeps its placements and status fixed, and
      // serializes with deleteEvent on the parent.
      await lockEvent(tx, parentEventId);
      const link = await eventDb.getEventLink(tx, parentEventId, { lock: 'share' });
      const parent = await eventDb.getEventById(tx, parentEventId);
      if (!link || !parent) throw new NotFoundError('Event not found');
      if (link.parent_event_id !== null) {
        throw new BadRequestError('A linked event cannot have linked events of its own');
      }
      if (link.status !== 'bracket' && link.status !== 'completed') {
        throw new BadRequestError('A second-chance event can be created once bracket play has started');
      }
      if (await eventDb.getSecondChanceChild(tx, parentEventId)) {
        throw new ConflictError('This event already has a second-chance event');
      }

      if (link.status === 'completed' && (await eligibleSecondChancePlayerIds(tx, link)).length === 0) {
        throw new BadRequestError('No players are eligible for a second-chance event');
      }

      // By default a second-chance event continues the parent's night: the parent's
      // handicap flag and distances, not the league's current setting.
      const handicapEnabled = input.handicap_enabled ?? parent.handicap_enabled;
      const created = await eventDb.createEvent(tx, {
        league_id: link.league_id,
        handicap_enabled: handicapEnabled,
        parent_event_id: parentEventId,
        link_type: 'second_chance',
        access_code: accessCode,
        event_date: input.event_date ?? parent.event_date,
        location: input.location !== undefined ? input.location : parent.location,
        lane_count: input.lane_count ?? parent.lane_count,
        putt_distance_ft: input.putt_distance_ft ?? parent.putt_distance_ft,
        bracket_frame_count: input.bracket_frame_count ?? parent.bracket_frame_count,
        ...bracketFormatSettingsOrThrow(SECOND_CHANCE_BRACKET_FORMAT, input),
        qualification_round_enabled: false,
        qualification_frame_count: parent.qualification_frame_count,
        entry_fee_per_player: input.entry_fee_per_player ?? null,
        admin_fees: input.admin_fees ?? null,
        admin_fee_per_player: input.admin_fee_per_player ?? null,
        team_size: 1,
        team_assignment: 'random_pairing',
        status: 'created',
      });

      await lendLanesTx(tx, { parentId: parentEventId, childId: created.id }, created.status, input.lane_ids ?? []);

      if (handicapEnabled && parent.handicap_enabled) {
        await handicapDb.replaceEventZoneDistances(tx, created.id, await handicapDb.getEventZoneDistances(tx, parentEventId));
      } else if (handicapEnabled) {
        await lockLeagueHandicap(tx, link.league_id);
        const handicap = await handicapDb.getLeagueHandicapSettings(tx, link.league_id);
        if (!handicap?.settings.enabled) throw new BadRequestError('This league does not use distance handicaps');
        await handicapDb.replaceEventZoneDistances(tx, created.id, await handicapDb.getLeagueZones(tx, link.league_id));
      }
      if (created.event_date !== parent.event_date) await coverNewNightTx(tx, created);
      return created;
    });
  } catch (error) {
    logger.error('Second-chance event creation failed', {
      userId: user.id,
      action: 'create_second_chance_event',
      parentEventId,
      outcome: 'failure',
      error: error instanceof Error ? error.message : String(error),
    });
    if (isUniqueViolation(error, 'events_one_second_chance_per_parent')) {
      throw new ConflictError('This event already has a second-chance event');
    }
    throw error;
  }

  logger.info('Second-chance event created', {
    userId: user.id,
    action: 'create_second_chance_event',
    eventId: child.id,
    parentEventId,
    outcome: 'success',
  });
  return child;
}

export async function eventLabel(tx: Tx, event: Pick<eventDb.EventData, 'league_id' | 'event_date' | 'link_type'>) {
  const league = await getLeagueById(tx, event.league_id);
  if (!league) throw new NotFoundError('League not found.');
  const label = `${league.name} · ${event.event_date}`;
  return event.link_type ? `${label} · ${event.link_type.replaceAll('_', ' ')}` : label;
}

/**
 * Delete an event and all related records, including hand-entered frames that only
 * reach the event through their results.
 *
 * Linked events still in 'created' status go with it; once one has moved past
 * 'created' (players paying a second entry, a bracket, results) the delete is refused.
 * The parent_event_id FK is ON DELETE RESTRICT as the backstop.
 */
export async function deleteEvent(eventId: string) {
  const { pg, user } = await requireEventAdmin(eventId);
  await withTransaction(pg, tx => deleteEventTx(tx, eventId.toLowerCase(), user.id));
}

/** Shared by coordinator and site deletion after authorization. Check the date under lock. */
export async function deleteEventTx(tx: Tx, eventId: string, actorId: string, confirmation?: { confirmDate: string }) {
  const childIds = (await eventDb.getChildEvents(tx, eventId)).map(child => child.id);
  const ownParentId = (await eventDb.getEventLink(tx, eventId))?.parent_event_id ?? null;
  // The parent too when deleting a second chance: its borrowed lanes go back first.
  const ids = [eventId, ...childIds, ...(ownParentId ? [ownParentId] : [])];
  await lockEvents(tx, ids);
  const locked = await eventDb.lockEventRows(tx, ids);
  const event = locked.find(row => row.id === eventId);
  if (!event) throw new NotFoundError('Event not found');
  if (confirmation && confirmation.confirmDate !== event.event_date) {
    throw new BadRequestError('Event date does not match.');
  }
  if (ownParentId !== event.parent_event_id || locked.some(row => row.league_id !== event.league_id)) {
    throw new ConflictError('The linked events do not match this event.');
  }
  // Known rows are already locked. Never acquire a row lock on an unexpected
  // child without its advisory lock.
  const children = await eventDb.getChildEvents(tx, eventId);
  if (children.some(child => !childIds.includes(child.id))) {
    throw new ConflictError('A linked event was just created for this event. Try again.');
  }
  if (children.some((child) => child.status !== 'created')) {
    throw new ConflictError(
      'This event has a linked event (such as a second-chance tournament) that has already started. Delete the linked event first.'
    );
  }
  await eventDb.lockEventMatchesAndLanes(tx, ids);
  for (const child of children) await returnAllLanesTx(tx, eventId, child.id);
  if (ownParentId) await returnAllLanesTx(tx, ownParentId, eventId);

  await lockLeagueHandicap(tx, event.league_id);
  const label = await eventLabel(tx, event);
  const eventIds = [...children.map(child => child.id), eventId];
  const unstarted = locked.filter(row => row.status === 'created' && eventIds.includes(row.id)).map(row => row.id);
  await setFreeNightsReleased(tx, unstarted, true);
  await saveDeletionCopy(tx, { kind: 'event', actorId, targetId: eventId, label, eventIds });
  for (const id of eventIds) {
    const unlinkedFrameIds = await frameDb.getUnlinkedMatchFrameIdsForEvent(tx, id);
    await eventDb.deleteEvent(tx, id);
    await frameDb.deleteEmptyUnlinkedMatchFrames(tx, unlinkedFrameIds);
  }
  return label;
}

/**
 * Validate event status transition and business rules
 */
export async function validateEventStatusTransition(
  eventId: string,
  newStatus: string,
  currentEvent: EventWithDetails,
  pg: Executor
) {
  const currentStatus = currentEvent.status;

  validateStatusFlow(currentStatus, newStatus);

  // Validation for pre-bracket to bracket transition
  if (currentStatus === 'pre-bracket' && newStatus === 'bracket') {
    const players = eligibleRoster(currentEvent.players, currentEvent.substituted_out_ids);
    const shortfall = teamSizeShortfallMessage(players.length, currentEvent.team_size);
    if (shortfall) {
      throw new BadRequestError(`${shortfall} before starting bracket play`);
    }

    // Always check payment
    const unpaidPlayers = players.filter(
      (player) => player.payment_type === null
    );
    if (unpaidPlayers.length > 0) {
      throw new BadRequestError(
        'All players must be marked as paid before starting bracket play'
      );
    }

    // Additionally check qualification if enabled
    if (currentEvent.qualification_round_enabled) {
      const qualificationRound = await eventDb.getQualificationRound(pg, eventId);

      if (!qualificationRound) {
        throw new BadRequestError('No qualification round found for this event');
      }

      const frameCounts = await eventDb.getQualificationFrameCounts(pg, eventId);

      const incompletePlayers = players.filter(
        (player) => (frameCounts[player.id] || 0) < qualificationRound.frame_count
      );

      if (incompletePlayers.length > 0) {
        throw new BadRequestError(
          `All players must complete ${qualificationRound.frame_count} qualifying frames before starting bracket play`
        );
      }
    }
  }
}

function validateStatusFlow(currentStatus: string, newStatus: string): void {
  const statusFlow: Record<string, string[]> = {
    'created': ['pre-bracket'],
    'pre-bracket': ['bracket'],
    'bracket': ['completed'],
    'completed': []
  };

  if (!statusFlow[currentStatus]?.includes(newStatus)) {
    throw new BadRequestError(`Invalid status transition from ${currentStatus} to ${newStatus}`);
  }
}

export interface UpdateEventSettingsPatch {
  status?: 'created' | 'pre-bracket' | 'completed';
  double_grand_final?: boolean;
  bracket_format?: BracketFormat;
  third_place_match?: boolean;
  team_size?: number;
  team_assignment?: TeamAssignment;
  force?: boolean;
}

/** Whether every decisive match in the generated bracket has a result. */
function isGeneratedBracketDecided(
  context: bracketDb.BracketResetContext | null,
  matches: PlacementMatch[],
  doubleGrandFinal: boolean
): boolean {
  if (!context) return false;
  if (playedFormat(stageFormat(context.stage.type), matches) === 'single_elimination') {
    return isSingleEliminationDecided(context.groups, context.rounds, matches);
  }
  const grandFinalGroup = context.groups.find((group) => isGrandFinalGroup('double_elimination', group.number));
  const grandFinalRounds = new Map(
    context.rounds
      .filter((round) => round.group_id === grandFinalGroup?.id)
      .map((round) => [round.id, round.number])
  );
  const grandFinalMatches = context.matches
    .filter((match) => grandFinalRounds.has(match.round_id) && match.number === 1)
    .map((match) => ({
      roundNumber: grandFinalRounds.get(match.round_id) as number,
      status: match.status,
      opponent1: match.opponent1 as PlacementOpponent | null,
      opponent2: match.opponent2 as PlacementOpponent | null,
    }));
  return isBracketDecided(grandFinalMatches, doubleGrandFinal);
}

/**
 * Authorize first, then atomically reconcile bracket settings, placements and status.
 * Completing a handicap event evaluates its players in the same transaction; the
 * result comes back as `handicap_summary`.
 */
export async function updateEventSettings(
  eventId: string,
  patch: UpdateEventSettingsPatch
): Promise<eventDb.EventData & { handicap_summary: EvaluationSummary | null }> {
  const { pg } = await requireEventAdmin(eventId);
  const before = await eventDb.getEventWithPlayers(pg, eventId, { includePaymentType: true }) as EventWithDetails;

  if (patch.status) {
    await validateEventStatusTransition(eventId, patch.status, before, pg);
  }

  const { handicapSummary } = await withTransaction(pg, (tx) => updateEventSettingsTx(tx, eventId, patch));

  const updated = await eventDb.getEventById(pg, eventId);
  if (!updated) throw new NotFoundError('Event not found');
  return { ...updated, handicap_summary: handicapSummary };
}

export async function updateEventSettingsTx(
  tx: Tx,
  eventId: string,
  patch: UpdateEventSettingsPatch
): Promise<{ handicapSummary: EvaluationSummary | null }> {
  // A second chance's completion gives its borrowed lanes back, so it needs its parent's
  // lock too; parent_event_id never changes, so reading it first is safe.
  const link = await eventDb.getEventLink(tx, eventId);
  const lentFromEventId = link?.link_type === 'second_chance' ? link.parent_event_id : null;
  await lockEvents(tx, lentFromEventId ? [lentFromEventId, eventId] : [eventId]);
  const current = await eventDb.getEventBracketConfig(tx, eventId, { lock: 'update' });
  if (!current) throw new NotFoundError('Event not found');

  if (patch.status) {
    validateStatusFlow(current.status, patch.status);
  }

  // A completed night's results are final: re-opening its grand final would change
  // the matches its handicap evaluation (and placements) were computed from.
  if (
    current.status === 'completed' &&
    patch.double_grand_final !== undefined &&
    patch.double_grand_final !== current.double_grand_final
  ) {
    throw new BadRequestError('The grand final format cannot be changed after the event is completed');
  }

  const formatChanging =
    (patch.bracket_format !== undefined && patch.bracket_format !== current.bracket_format) ||
    (patch.third_place_match !== undefined && patch.third_place_match !== current.third_place_match);
  if (formatChanging && current.status !== 'created' && current.status !== 'pre-bracket') {
    throw new BadRequestError('Bracket format can only be changed before bracket play starts');
  }
  const bracketSettings = bracketFormatSettingsOrThrow(current, patch);

  if (patch.team_size !== undefined || patch.team_assignment !== undefined) {
    // Teams are formed when bracket play starts; after that the format is history.
    if (current.status !== 'created' && current.status !== 'pre-bracket') {
      throw new BadRequestError('Team format can only be changed before bracket play starts');
    }
    const formatError = teamFormatError({
      teamSize: patch.team_size ?? current.team_size,
      teamAssignment: patch.team_assignment ?? current.team_assignment,
    });
    if (formatError) {
      throw new BadRequestError(formatError);
    }
  }

  if (current.status === 'bracket' && patch.status === 'completed') {
    const context = await bracketDb.getBracketResetContext(tx, eventId);
    const participants = await bracketDb.getParticipantsForEvent(tx, eventId);
    const format = stageFormat(context?.stage.type);
    const matches: PlacementMatch[] = (context?.matches ?? []).map((match) => ({
      id: match.id,
      round_id: match.round_id,
      status: match.status,
      opponent1: match.opponent1 as PlacementOpponent | null,
      opponent2: match.opponent2 as PlacementOpponent | null,
    }));

    if (!patch.force && !isGeneratedBracketDecided(context, matches, bracketSettings.double_grand_final)) {
      throw new ConflictError(BRACKET_NOT_DECIDED_MESSAGE);
    }

    const seedByTeam = new Map((await teamDb.getTeamsForSeeding(tx, eventId)).map((team) => [team.id, team.seed]));
    const placements = computeEventPlacements({
      eventId,
      format,
      groups: context?.groups ?? [],
      rounds: context?.rounds ?? [],
      matches,
      participants: participants.map((participant) => ({
        ...participant,
        seed: participant.team_id === null ? null : seedByTeam.get(participant.team_id),
      })),
    });
    await eventPlacementDb.upsertEventPlacements(tx, placements);
  }

  if (!bracketSettings.double_grand_final && current.double_grand_final) {
    await archiveGrandFinalResetMatchTx(tx, eventId);
  } else if (bracketSettings.double_grand_final && !current.double_grand_final) {
    await restoreGrandFinalResetMatchTx(tx, eventId);
  }

  await eventDb.updateEventSettings(tx, eventId, {
    ...(patch.status ? { status: patch.status } : {}),
    ...(bracketSettings.bracket_format !== current.bracket_format
      ? { bracket_format: bracketSettings.bracket_format }
      : {}),
    ...(bracketSettings.double_grand_final !== current.double_grand_final
      ? { double_grand_final: bracketSettings.double_grand_final }
      : {}),
    ...(bracketSettings.third_place_match !== current.third_place_match
      ? { third_place_match: bracketSettings.third_place_match }
      : {}),
    ...(patch.team_size !== undefined ? { team_size: patch.team_size } : {}),
    ...(patch.team_assignment !== undefined ? { team_assignment: patch.team_assignment } : {}),
  });

  if (lentFromEventId && patch.status === 'completed') {
    await returnAllLanesTx(tx, lentFromEventId, eventId);
  }

  // Last in the transaction: both take the league handicap lock, which comes after
  // every event, match and lane lock.
  if (current.status === 'created' && patch.status === 'pre-bracket') {
    // The authoritative refresh: qualification runs in pre-bracket, so this is the
    // last moment before any putt can be recorded.
    await refreshEntrySnapshots(tx, eventId);
  }
  const handicapSummary = patch.status === 'completed' ? await evaluateEventHandicaps(tx, eventId) : null;
  return { handicapSummary };
}

/**
 * Update an event
 */
export async function updateEvent(
  eventId: string,
  data: Record<string, unknown>
) {
  const { pg } = await requireEventAdmin(eventId);
  return eventDb.updateEvent(pg, eventId, data);
}

/**
 * Preview the teams for a pre-bracket event without persisting anything.
 * Random formats return the server's draw; manual assignment returns the roster
 * with scores and no teams, for the organizer to build.
 */
export async function previewTeams(eventId: string): Promise<TeamPreview> {
  const { pg } = await requireEventAdmin(eventId);
  const registered = await getEventWithPlayersForAdmin(pg, eventId);
  if (registered.status !== 'pre-bracket') {
    throw new BadRequestError('Team preview is only available for events in pre-bracket status');
  }
  // Starting the bracket still requires everyone paid; the preview shows only who has.
  const eligible = eligibleRoster(registered.players, registered.substituted_out_ids);
  const paidPlayers = eligible.filter((player) => player.payment_type != null);
  if (paidPlayers.length === 0) {
    throw new BadRequestError('No players have been marked as paid yet');
  }
  try {
    return await computeTeamPreview(pg, eventId, { ...registered, players: paidPlayers });
  } catch (error) {
    const unpaid = eligible.length - paidPlayers.length;
    if (!(error instanceof UnevenDrawError) || unpaid === 0) throw error;
    throw new BadRequestError(
      `${unpaid} registered player${unpaid === 1 ? " isn't" : "s aren't"} marked paid, and the ${paidPlayers.length} paid can't be split into even teams. Mark everyone paid or remove whoever isn't playing, then preview again.`
    );
  }
}

async function computeTeamPreview(ex: Executor, eventId: string, event: EventWithDetails): Promise<TeamPreview> {
  const format: TeamFormat = { teamSize: event.team_size, teamAssignment: event.team_assignment };
  const playerScores = await computePlayerScoresDb(ex, eventId, event);
  const entryById = new Map((event.players ?? []).map((entry) => [entry.id, entry]));
  const zoneOf = (eventPlayerId: string) => ({
    zone: entryById.get(eventPlayerId)?.zone ?? null,
    puttDistanceFt: entryById.get(eventPlayerId)?.putt_distance_ft ?? null,
  });

  const kept = await eventDb.getReopenedTeamDraft(ex, eventId);
  if (kept) {
    // Kept teams are full, so anyone left over would have no team.
    const shortfall = teamSizeShortfallMessage(playerScores.length, format.teamSize);
    if (shortfall && format.teamAssignment === 'random_flat') throw new UnevenDrawError(shortfall);
    const preview = keptTeamPreview({ scores: playerScores, kept, teamSize: format.teamSize, pooled: usesPools(format) });
    return {
      teamSize: format.teamSize,
      teamAssignment: format.teamAssignment,
      players: preview.players.map((player) => ({
        eventPlayerId: player.eventPlayerId,
        playerName: player.playerName,
        pfaScore: player.pfaScore,
        scoringMethod: player.scoringMethod,
        pool: player.pool,
        ...zoneOf(player.eventPlayerId),
      })),
      teamPairings: preview.teamPairings,
      keptTeamCount: preview.keptTeamCount,
      newTeamSeeds: preview.newTeamSeeds,
    };
  }

  const entrants: Array<PlayerScore & { pool: 'A' | 'B' | null }> = usesPools(format)
    ? assignPoolsFromScores(playerScores)
    : playerScores.map((player) => ({ ...player, pool: null }));
  const teamPairings = format.teamAssignment === 'manual' ? [] : computeTeamPairings(format, entrants);

  return {
    teamSize: format.teamSize,
    teamAssignment: format.teamAssignment,
    players: entrants.map((entrant) => ({
      eventPlayerId: entrant.eventPlayerId,
      playerName: entrant.playerName,
      pfaScore: entrant.pfaScore,
      scoringMethod: entrant.scoringMethod,
      pool: entrant.pool,
      ...zoneOf(entrant.eventPlayerId),
    })),
    teamPairings,
  };
}

/**
 * Handle the transition from pre-bracket to bracket status, in one transaction:
 * player scores (and pools, for the random doubles draw), teams, lanes, event status,
 * bracket structure and initial lane assignments all commit together or not at all.
 *
 * @param eventId - The event ID
 * @param event - The event with details
 * @param providedPoolAssignments - Pool choice from the preview; random doubles draw only
 * @param providedTeamPairings - Teams from the preview; required for manual assignment
 * @param options.teamAssignment - 'manual' when the organizer hand-edited a random draw;
 *   recorded on the event in the same transaction that starts the bracket
 */
export async function transitionEventToBracket(
  eventId: string,
  event: EventWithDetails,
  providedPoolAssignments?: ProvidedPoolAssignment[],
  providedTeamPairings?: ProvidedTeamPairing[],
  options: { teamAssignment?: 'manual' } = {}
) {
  const { pg } = await requireEventAdmin(eventId);
  await transitionEventToBracketDb(pg, eventId, event, providedPoolAssignments, providedTeamPairings, options);
}

/**
 * Start bracket play (see `transitionEventToBracket`) with one permission check for
 * the whole request: the event is loaded, started and read back on the connection
 * that authorization returned. Returns the started event.
 */
export async function startBracketPlay(
  eventId: string,
  providedPoolAssignments?: ProvidedPoolAssignment[],
  providedTeamPairings?: ProvidedTeamPairing[],
  options: { teamAssignment?: 'manual' } = {}
): Promise<EventWithDetails> {
  const { pg } = await requireEventAdmin(eventId);
  const event = await getEventWithPlayersForAdmin(pg, eventId);
  await transitionEventToBracketDb(pg, eventId, event, providedPoolAssignments, providedTeamPairings, options);
  return getEventWithPlayersForAdmin(pg, eventId);
}

/** An event with its players as its league admins see it. Callers authorize as event admin first. */
function getEventWithPlayersForAdmin(pg: Executor, eventId: string): Promise<EventWithDetails> {
  return eventDb.getEventWithPlayers(pg, eventId, { includePaymentType: true }) as Promise<EventWithDetails>;
}

async function transitionEventToBracketDb(
  pg: Executor,
  eventId: string,
  event: EventWithDetails,
  providedPoolAssignments: ProvidedPoolAssignment[] | undefined,
  providedTeamPairings: ProvidedTeamPairing[] | undefined,
  options: { teamAssignment?: 'manual' }
) {
  await validateEventStatusTransition(eventId, 'bracket', event, pg);

  const format: TeamFormat = {
    teamSize: event.team_size,
    teamAssignment: options.teamAssignment ?? event.team_assignment,
  };
  if (usesPools(format)) {
    if ((providedPoolAssignments === undefined) !== (providedTeamPairings === undefined)) {
      throw new BadRequestError('Pool assignments and team pairings must be provided together');
    }
  } else if (providedPoolAssignments !== undefined) {
    throw new BadRequestError('Pool assignments apply only to the random doubles draw');
  }
  if (format.teamAssignment === 'manual' && providedTeamPairings === undefined) {
    throw new BadRequestError('Build every team before starting bracket play');
  }

  // Use provided pairings if available, otherwise compute new ones
  const playerScores = await computePlayerScoresDb(pg, eventId, event);
  const recomputedPools = usesPools(format) ? assignPoolsFromScores(playerScores) : undefined;
  const poolAssignments = recomputedPools && (providedPoolAssignments ?? recomputedPools);
  const teamPairings = providedTeamPairings ?? computeTeamPairings(format, recomputedPools ?? playerScores);

  await startBracket(pg, eventId, poolAssignments, teamPairings, playerScores, options);
}

/**
 * Start bracket play for a pre-bracket event (the transactional part of
 * `transitionEventToBracket`). Callers authorize and validate first.
 *
 * The team format is read from the locked event row. Every format validates team
 * composition; only the random doubles draw takes pool assignments and validates
 * pool pairing. `playerScores` are the server-computed scores; when omitted they
 * are taken from complete `poolAssignments`. `options.teamAssignment` switches the
 * event to manual assignment as part of the start, so a cancelled or failed start
 * leaves the event's format unchanged.
 */
export async function startBracket(
  pg: Executor,
  eventId: string,
  poolAssignments: ProvidedPoolAssignment[] | undefined,
  teamPairings: ProvidedTeamPairing[],
  playerScores?: PlayerScore[],
  options: { teamAssignment?: 'manual' } = {}
): Promise<void> {
  const authoritativeScores = playerScores ?? (poolAssignments ?? []).map((assignment) => {
    if (
      assignment.playerId === undefined ||
      assignment.playerName === undefined ||
      assignment.pfaScore === undefined ||
      assignment.scoringMethod === undefined ||
      assignment.defaultPool === undefined
    ) {
      throw new BadRequestError('Server-computed player scores are required');
    }
    return {
      eventPlayerId: assignment.eventPlayerId,
      playerId: assignment.playerId,
      playerName: assignment.playerName,
      pfaScore: assignment.pfaScore,
      scoringMethod: assignment.scoringMethod,
      defaultPool: assignment.defaultPool,
    };
  });

  await withTransaction(pg, async (tx) => {
    await lockEvent(tx, eventId);

    const current = await eventDb.getEventBracketConfig(tx, eventId, { lock: 'update' });
    if (!current) {
      throw new NotFoundError('Event not found');
    }
    if (current.status !== 'pre-bracket') {
      throw new BadRequestError(`Event must be in pre-bracket status to start bracket play (current status: ${current.status})`);
    }

    const format: TeamFormat = {
      teamSize: current.team_size,
      teamAssignment: options.teamAssignment ?? current.team_assignment,
    };
    if (format.teamAssignment !== current.team_assignment) {
      await eventDb.updateEventSettings(tx, eventId, { team_assignment: format.teamAssignment });
    }
    const pools = usesPools(format);
    if (pools && poolAssignments === undefined) {
      throw new BadRequestError('Pool assignments are required for the random doubles draw');
    }
    if (!pools && poolAssignments !== undefined) {
      throw new BadRequestError('Pool assignments apply only to the random doubles draw');
    }

    const { entryIds, substitutedOutIds } = await eventPlayerDb.getEventRosterIds(tx, eventId);
    assertRosterCurrent(eligibleRoster(entryIds, substitutedOutIds), authoritativeScores);
    const assignments = pools
      ? resolvePoolAssignments({ players: authoritativeScores, providedPoolAssignments: poolAssignments! })
      : null;
    const teams = validateTeamComposition({
      players: authoritativeScores,
      teams: teamPairings,
      teamSize: format.teamSize,
    });
    if (assignments) {
      validatePoolPairing({ teams, assignments });
    }

    // Scores are recorded for every format; pool only for the random doubles draw.
    const poolById = new Map(assignments?.map((a) => [a.eventPlayerId, a.pool]) ?? []);
    await eventPlayerDb.applyPlayerScores(
      tx,
      eventId,
      authoritativeScores.map((player) => ({
        event_player_id: player.eventPlayerId,
        pool: poolById.get(player.eventPlayerId) ?? null,
        pfa_score: player.pfaScore,
        scoring_method: player.scoringMethod,
      }))
    );

    // team_members.role is written only where it is true (pool-paired doubles), until it is dropped.
    const roleOf = (eventPlayerId: string) => {
      const pool = poolById.get(eventPlayerId);
      return pool ? (`${pool}_pool` as const) : null;
    };
    await teamDb.insertTeamsWithMembers(
      tx,
      eventId,
      teams.map((tp) => ({
        seed: tp.seed,
        pool_combo: tp.poolCombo,
        members: tp.members.map((m) => ({
          event_player_id: m.eventPlayerId,
          role: roleOf(m.eventPlayerId),
          slot: m.slot,
        })),
      }))
    );

    // A second chance plays on lanes lent by its main event, never lanes of its own.
    if (current.link_type !== 'second_chance' && current.lane_count > 0 && !(await laneDb.hasLanes(tx, eventId))) {
      await laneDb.insertLanes(tx, eventId, current.lane_count);
    }

    await eventDb.setEventStatus(tx, eventId, 'bracket', { clearReopenedTeamDraft: true });
    await createBracketTx(tx, eventId, current);
    await autoAssignLanesTx(tx, eventId);
    // Best effort, for entries still without frames (e.g. a zone change during a
    // pre-bracket with no qualification). Last: it takes the league handicap lock.
    await refreshEntrySnapshots(tx, eventId);
  });
}

export interface EventPayoutInfo {
  entry_fee_per_player: number;
  admin_fees: number;
  admin_fee_per_player: number;
  payout_pool_override: number | null;
  player_count: number;
  team_count: number;
  total_pot: number;
  structure: PayoutPlace[];
  payouts: PayoutBreakdown[];
  is_custom: boolean;
}

/**
 * Get computed payout breakdown for an event
 */
export async function getEventPayouts(eventId: string): Promise<EventPayoutInfo | null> {
  const event = await getEventWithPlayers(eventId);

  if (event.entry_fee_per_player == null) {
    return null;
  }

  const entryFee = Number(event.entry_fee_per_player);
  const adminFees = Number(event.admin_fees ?? 0);
  const adminFeePerPlayer = Number(event.admin_fee_per_player ?? 0);
  const payoutPoolOverride = event.payout_pool_override != null ? Number(event.payout_pool_override) : null;
  const playerCount = (event.players ?? []).filter((player) => player.counts_toward_payout !== false).length;
  const teamCount = event.teams?.length ?? 0;
  const totalPot = entryFee * playerCount;

  const isCustom = event.payout_structure !== null;
  const structure: PayoutPlace[] = isCustom
    ? (event.payout_structure as PayoutPlace[])
    : getDefaultPayoutStructure(teamCount);

  const payouts = calculatePayouts(entryFee, playerCount, structure, adminFees, adminFeePerPlayer, payoutPoolOverride);

  return {
    entry_fee_per_player: entryFee,
    admin_fees: adminFees,
    admin_fee_per_player: adminFeePerPlayer,
    payout_pool_override: payoutPoolOverride,
    player_count: playerCount,
    team_count: teamCount,
    total_pot: totalPot,
    structure,
    payouts,
    is_custom: isCustom,
  };
}

/**
 * Update payout structure for an event (admin only, bracket status)
 */
export async function updateEventPayouts(
  eventId: string,
  payoutStructure: PayoutPlace[] | null,
  payoutPoolOverride?: number | null
): Promise<void> {
  const { pg } = await requireEventAdmin(eventId);

  const event = await eventDb.getEventById(pg, eventId);
  if (!event) {
    throw new BadRequestError('Event not found');
  }

  if (event.status !== 'bracket') {
    throw new BadRequestError('Payout structure can only be edited during bracket play');
  }

  if (payoutStructure !== null) {
    const sum = payoutStructure.reduce((acc, p) => acc + p.percentage, 0);
    if (Math.abs(sum - 100) > 0.01) {
      throw new BadRequestError('Payout percentages must sum to 100');
    }

    for (let i = 0; i < payoutStructure.length; i++) {
      if (payoutStructure[i].place !== i + 1) {
        throw new BadRequestError('Places must be sequential starting from 1');
      }
    }
  }

  await eventDb.updateEventPayouts(pg, eventId, payoutStructure, payoutPoolOverride);
}
