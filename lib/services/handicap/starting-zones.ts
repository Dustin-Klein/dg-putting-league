import 'server-only';
import { NotFoundError } from '@/lib/errors';
import { authorizeEventAdmin } from '@/lib/services/auth';
import * as handicapDb from '@/lib/repositories/handicap-repository.db';
import * as qualificationRepo from '@/lib/repositories/qualification-repository.db';
import {
  DEFAULT_HANDICAP_SETTINGS,
  type EventStartingZones,
  type StartingZoneSuggestion,
} from '@/lib/types/handicap';
import { hasNoZoneRecord, startingZoneRevision, suggestStartingZone } from './decision';
import { PUTTS_PER_FRAME } from './stats';

export { hasNoZoneRecord, startingZoneRevision, suggestStartingZone } from './decision';

/**
 * Event admin: starting-zone suggestions for paid, active players with no zone record.
 * Empty unless the event is a zone night with a shared qualifying distance in `pre-bracket`.
 * Pure read: takes no locks and never creates a qualification round.
 */
export async function getStartingZoneSuggestions(eventId: string): Promise<EventStartingZones> {
  const { pg } = await authorizeEventAdmin(eventId);
  const event = await handicapDb.getEventHandicapContext(pg, eventId);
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
    handicapDb.getLeagueHandicapSettings(pg, event.league_id),
    handicapDb.getEventZoneDistances(pg, eventId),
    handicapDb.getLeagueZones(pg, event.league_id),
    qualificationRepo.getQualificationRoundFull(pg, eventId),
    handicapDb.getStartingZoneEntries(pg, eventId),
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
    handicapDb.getOpenPeriodZoneRecords(pg, event.league_id, entries.map((entry) => entry.player_id)),
    qualificationRepo.getQualificationFramesBulk(pg, eventId, entries.map((entry) => entry.id)),
  ]);

  const settings = stored?.settings ?? DEFAULT_HANDICAP_SETTINGS;
  const framesRequired = round?.frame_count ?? event.qualification_frame_count;
  const sharedDistance = event.qualification_distance_ft;

  const players: StartingZoneSuggestion[] = [];
  for (const entry of entries) {
    const record = zoneRecords.get(entry.player_id);
    if (!hasNoZoneRecord(record)) continue;

    const frames = framesByEntry[entry.id] ?? [];
    const framesCompleted = frames.length;
    const puttsMade = frames.reduce((sum, frame) => sum + frame.putts_made, 0);
    const puttsAttempted = framesCompleted * PUTTS_PER_FRAME;
    const currentZone = record?.period?.zone ?? entry.zone ?? settings.default_zone;
    const suggestedZone = framesCompleted >= framesRequired
      ? suggestStartingZone(puttsMade, puttsAttempted, sharedDistance, zones, settings)
      : null;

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
      revision: startingZoneRevision(frames),
    });
  }

  return {
    event_id: eventId,
    qualification_distance_ft: sharedDistance,
    zones,
    players,
  };
}
