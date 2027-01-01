import 'server-only';
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/errors';
import { authorizeEventAdmin } from '@/lib/services/auth';
import { withTransaction, type Executor } from '@/lib/db/tx';
import * as handicapDb from '@/lib/repositories/handicap-repository.db';
import * as qualificationRepo from '@/lib/repositories/qualification-repository.db';
import {
  DEFAULT_HANDICAP_SETTINGS,
  type EventStartingZones,
  type StartingZoneConfirmation,
  type StartingZoneSuggestion,
} from '@/lib/types/handicap';
import { hasNoZoneRecord, startingZoneRevision, suggestStartingZone } from './decision';
import { refreshEntrySnapshots } from './snapshot';
import { PUTTS_PER_FRAME } from './stats';
import { lockUnstartedEventsAndHandicap } from './zone-service';

export { hasNoZoneRecord, startingZoneRevision, suggestStartingZone } from './decision';

/** Shared between GET and POST so optimistic-concurrency checks cannot drift from the GET view. */
function entryStartingZoneState(
  entry: { zone: number | null; starting_zone_revision: string | null },
  record: handicapDb.ZoneRecordState | undefined,
  defaultZone: number
): { currentZone: number; confirmed: boolean } {
  return {
    currentZone: record?.period?.zone ?? entry.zone ?? defaultZone,
    confirmed: entry.starting_zone_revision !== null,
  };
}

async function readStartingZoneSuggestions(ex: Executor, eventId: string): Promise<EventStartingZones> {
  const event = await handicapDb.getEventHandicapContext(ex, eventId);
  if (!event) throw new NotFoundError('Event not found');

  if (
    !event.handicap_enabled ||
    !event.qualification_round_enabled ||
    event.qualification_distance_ft === null ||
    event.status !== 'pre-bracket'
  ) {
    return {
      event_id: eventId,
      qualification_distance_ft: null,
      zones: [],
      players: [],
    };
  }

  const [stored, eventZones, leagueZones, round, entries] = await Promise.all([
    handicapDb.getLeagueHandicapSettings(ex, event.league_id),
    handicapDb.getEventZoneDistances(ex, eventId),
    handicapDb.getLeagueZones(ex, event.league_id),
    qualificationRepo.getQualificationRoundFull(ex, eventId),
    handicapDb.getStartingZoneEntries(ex, eventId),
  ]);

  const eventZoneMap = new Map(eventZones.map((zone) => [zone.zone, zone.distance_ft]));
  const zones = leagueZones.length > 0
    ? leagueZones.map((zone) => ({ zone: zone.zone, distance_ft: eventZoneMap.get(zone.zone) ?? zone.distance_ft }))
    : eventZones;

  if (entries.length === 0) {
    return {
      event_id: eventId,
      qualification_distance_ft: event.qualification_distance_ft,
      zones,
      players: [],
    };
  }

  const [zoneRecords, framesByEntry] = await Promise.all([
    handicapDb.getOpenPeriodZoneRecords(ex, event.league_id, entries.map((entry) => entry.player_id)),
    qualificationRepo.getQualificationFramesBulk(ex, eventId, entries.map((entry) => entry.id)),
  ]);

  const settings = stored?.settings ?? DEFAULT_HANDICAP_SETTINGS;
  const framesRequired = round?.frame_count ?? event.qualification_frame_count;
  const sharedDistance = event.qualification_distance_ft;

  const players: StartingZoneSuggestion[] = [];
  for (const entry of entries) {
    const record = zoneRecords.get(entry.player_id);
    const { currentZone, confirmed } = entryStartingZoneState(entry, record, settings.default_zone);
    if (!hasNoZoneRecord(record, { confirmedHere: confirmed })) continue;

    const frames = framesByEntry[entry.id] ?? [];
    const framesCompleted = frames.length;
    const puttsMade = frames.reduce((sum, frame) => sum + frame.putts_made, 0);
    const puttsAttempted = framesCompleted * PUTTS_PER_FRAME;
    const suggestedZone = framesCompleted >= framesRequired
      ? suggestStartingZone(puttsMade, puttsAttempted, sharedDistance, zones, settings)
      : null;
    const revision = startingZoneRevision(frames);

    players.push({
      event_player_id: entry.id,
      player_id: entry.player_id,
      player_name: entry.player_name,
      player_number: entry.player_number,
      frames_completed: framesCompleted,
      frames_required: framesRequired,
      putts_made: puttsMade,
      putts_attempted: puttsAttempted,
      current_zone: currentZone,
      suggested_zone: suggestedZone,
      revision,
      confirmed,
      score_changed: confirmed && entry.starting_zone_revision !== revision,
    });
  }

  return {
    event_id: eventId,
    qualification_distance_ft: sharedDistance,
    zones,
    players,
  };
}

/**
 * Event admin: starting-zone suggestions for paid, active players with no zone record.
 * Empty unless the event is a zone night with a shared qualifying distance in `pre-bracket`.
 * Pure read: takes no locks and never creates a qualification round.
 */
export async function getStartingZoneSuggestions(eventId: string): Promise<EventStartingZones> {
  const { pg } = await authorizeEventAdmin(eventId);
  return readStartingZoneSuggestions(pg, eventId);
}

/**
 * Event admin: confirm starting zones for finished qualifiers without a zone record,
 * all or nothing. Rewrites each player's `initial` period in place (leaving
 * `started_by_event_id` null), records the frame revision on this event's entry, and
 * refreshes unstarted entries across the league.
 */
export async function confirmStartingZones(
  eventId: string,
  assignments: readonly StartingZoneConfirmation[]
): Promise<EventStartingZones> {
  const { user, pg } = await authorizeEventAdmin(eventId);
  if (assignments.length === 0) throw new BadRequestError('Choose at least one player');
  const entryIds = assignments.map((assignment) => assignment.event_player_id);
  if (new Set(entryIds).size !== entryIds.length) {
    throw new BadRequestError('A player is listed more than once');
  }

  await withTransaction(pg, async (tx) => {
    const initialEvent = await handicapDb.getEventHandicapContext(tx, eventId);
    if (!initialEvent) throw new NotFoundError('Event not found');

    const { eventIds, before: lockedEntries } = await lockUnstartedEventsAndHandicap(
      tx,
      initialEvent.league_id,
      {
        extraEventIds: [eventId],
        beforeHandicapLock: () => handicapDb.lockStartingZoneEntries(tx, eventId, entryIds),
      }
    );

    const event = await handicapDb.getEventHandicapContext(tx, eventId);
    if (!event) throw new NotFoundError('Event not found');
    if (
      !event.handicap_enabled ||
      !event.qualification_round_enabled ||
      event.qualification_distance_ft === null
    ) {
      throw new BadRequestError('This event does not suggest starting zones');
    }
    if (event.status !== 'pre-bracket') {
      throw new ConflictError('Starting zones can only be confirmed before bracket play starts');
    }

    const leagueZones = await handicapDb.getLeagueZones(tx, event.league_id);
    const distanceOf = new Map(leagueZones.map((zone) => [zone.zone, zone.distance_ft]));
    const unknownZone = assignments.find((assignment) => !distanceOf.has(assignment.zone));
    if (unknownZone) throw new BadRequestError(`Zone ${unknownZone.zone} does not exist in this league`);

    const entryById = new Map(lockedEntries.map((entry) => [entry.id, entry]));
    const playerIds = lockedEntries.map((entry) => entry.player_id);
    const nameOf = new Map((await handicapDb.getPlayersByIds(tx, playerIds)).map((player) => [player.id, player.full_name]));
    const refuse = (reason: string) => new ConflictError(`${reason} No zones were saved. Check the list again.`);
    for (const assignment of assignments) {
      const entry = entryById.get(assignment.event_player_id);
      if (!entry) throw refuse('A player is no longer in this event.');
      const name = nameOf.get(entry.player_id);
      if (entry.is_substituted_out) throw refuse(`${name} was substituted out.`);
      if (entry.payment_type === null) throw refuse(`${name} is no longer marked as paid.`);
    }

    const [stored, round, framesByEntry, zoneRecords] = await Promise.all([
      handicapDb.getLeagueHandicapSettings(tx, event.league_id),
      qualificationRepo.getQualificationRoundFull(tx, eventId),
      qualificationRepo.getQualificationFramesBulk(tx, eventId, entryIds),
      handicapDb.getOpenPeriodZoneRecords(tx, event.league_id, playerIds),
    ]);

    const settings = stored?.settings ?? DEFAULT_HANDICAP_SETTINGS;
    const framesRequired = round?.frame_count ?? event.qualification_frame_count;
    const rewrites: Array<{ id: string; zone: number; distance_ft: number; note: string }> = [];
    const inserts: handicapDb.NewZonePeriod[] = [];
    const revisionUpdates: Array<{ id: string; revision: string }> = [];

    for (const assignment of assignments) {
      const entry = entryById.get(assignment.event_player_id)!;
      const name = nameOf.get(entry.player_id);
      const frames = framesByEntry[entry.id] ?? [];
      if (frames.length < framesRequired) {
        throw refuse(`${name} hasn’t finished qualifying.`);
      }

      const record = zoneRecords.get(entry.player_id);
      const { currentZone, confirmed } = entryStartingZoneState(entry, record, settings.default_zone);
      if (!hasNoZoneRecord(record, { confirmedHere: confirmed })) {
        throw refuse(`${name} already has a zone in this league.`);
      }

      const currentRevision = startingZoneRevision(frames);
      if (currentRevision !== assignment.revision) {
        throw refuse(`${name}’s qualification score changed.`);
      }

      if (currentZone !== assignment.expected_zone || confirmed !== assignment.expected_confirmed) {
        throw refuse(`${name}’s starting zone was already updated.`);
      }

      const puttsMade = frames.reduce((sum, frame) => sum + frame.putts_made, 0);
      const puttsAttempted = frames.length * PUTTS_PER_FRAME;
      const note = `${puttsMade} of ${puttsAttempted} from ${event.qualification_distance_ft} ft`;
      const distance = distanceOf.get(assignment.zone)!;

      if (record?.period) {
        rewrites.push({ id: record.period.id, zone: assignment.zone, distance_ft: distance, note });
      } else {
        inserts.push({
          player_id: entry.player_id,
          zone: assignment.zone,
          distance_ft: distance,
          start_reason: 'initial',
          started_by_user: user.id,
          started_by_event_id: null,
          note,
        });
      }
      revisionUpdates.push({ id: entry.id, revision: currentRevision });
    }

    const rewritten = await handicapDb.updateOpenPeriodStarts(tx, rewrites, {
      started_by_user: user.id,
      note: null,
    });
    if (rewritten.length !== rewrites.length) {
      throw refuse('A player’s zone just changed.');
    }
    await handicapDb.insertOpenPeriods(tx, event.league_id, inserts);
    await handicapDb.setStartingZoneRevisions(tx, eventId, revisionUpdates);

    const entriesByEvent = await handicapDb.getEntryIdsByEvent(tx, eventIds, playerIds);
    for (const [unstartedEventId, affectedEntryIds] of entriesByEvent) {
      await refreshEntrySnapshots(tx, unstartedEventId, { entryIds: affectedEntryIds });
    }
  });

  return readStartingZoneSuggestions(pg, eventId);
}
