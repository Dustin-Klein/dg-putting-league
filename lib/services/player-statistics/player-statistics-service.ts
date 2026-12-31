import 'server-only';
import { NotFoundError } from '@/lib/errors';
import type {
  PlayerProfile,
  PlayerLeagueStatistics,
  PlayerMakeRateByDistance,
  PlayerStatistics,
  PlayerEventHistory,
  PlayerOngoingEvent,
} from '@/lib/types/player-statistics';
import * as playerStatsRepo from '@/lib/repositories/player-statistics-repository.db';
import { authorizePublicRead, getViewer } from '@/lib/services/auth';

export const CURRENT_LEAGUE_DAYS = 120;

/**
 * Get complete player profile with statistics and event history
 */
export async function getPlayerProfile(
  playerNumber: number,
  today = new Date().toISOString().slice(0, 10)
): Promise<PlayerProfile> {
  const { pg } = authorizePublicRead();
  const viewer = await getViewer();

  const player = await playerStatsRepo.getPlayerByNumber(pg, playerNumber);
  if (!player) {
    throw new NotFoundError('Player not found');
  }

  const { participations: eventParticipations, teamInfoMap } =
    await playerStatsRepo.getPlayerParticipations(pg, player.id, viewer?.id ?? null, viewer?.isSiteAdmin ?? false);

  // Separate completed events from ongoing events
  const completedParticipations = eventParticipations.filter(
    (ep) => ep.eventStatus === 'completed'
  );
  const ongoingParticipations = eventParticipations.filter(
    (ep) => ep.eventStatus !== 'completed'
  );

  const completedEventPlayerIds = completedParticipations.map((ep) => ep.eventPlayerId);
  const completedEventIds = [...new Set(completedParticipations.map((ep) => ep.eventId))];
  const teamIds = [...new Set([...teamInfoMap.values()].map((ti) => ti.teamId))];
  const { frameResults, placements, matchRecordsByTeam } =
    completedEventPlayerIds.length === 0
      ? { frameResults: [], placements: [], matchRecordsByTeam: new Map() }
      : await playerStatsRepo.getCompletedProfileData(
          pg, completedEventPlayerIds, completedEventIds, teamIds
        );

  const eventHistory = buildEventHistory(
    completedParticipations,
    teamInfoMap,
    matchRecordsByTeam,
    placements
  );

  const ongoingEvents = buildOngoingEvents(ongoingParticipations, teamInfoMap);

  return {
    player,
    ...leagueBreakdown(eventParticipations, eventHistory, frameResults, today),
    statistics: calculateStatistics(eventHistory, matchRecordsByTeam, frameResults),
    eventHistory,
    ongoingEvents,
  };
}

function leagueBreakdown(
  entries: playerStatsRepo.EventParticipation[],
  history: PlayerEventHistory[],
  frames: playerStatsRepo.FrameResultData[],
  today: string
) {
  const cutoff = new Date(today);
  cutoff.setUTCDate(cutoff.getUTCDate() - CURRENT_LEAGUE_DAYS);
  const earliest = cutoff.toISOString().slice(0, 10);
  const byLeague = new Map<string, {
    leagueName: string;
    defaultPool: PlayerLeagueStatistics['defaultPool'];
    isCurrent: boolean;
    events: PlayerEventHistory[];
    frames: playerStatsRepo.FrameResultData[];
  }>();
  for (const { leagueId, leagueName, defaultPool, eventStatus, eventDate } of entries) {
    const league = byLeague.get(leagueId) ?? {
      leagueName, defaultPool, isCurrent: false, events: [], frames: [],
    };
    league.isCurrent ||= eventStatus !== 'completed' || (eventDate >= earliest && eventDate <= today);
    byLeague.set(leagueId, league);
  }
  for (const event of history) byLeague.get(event.leagueId)!.events.push(event);

  const byEntry = new Map(entries.map(entry => [entry.eventPlayerId, entry]));
  for (const frame of frames) {
    const entry = byEntry.get(frame.eventPlayerId)!;
    byLeague.get(entry.leagueId)!.frames.push(frame);
  }

  const leagues: PlayerLeagueStatistics[] = [];
  for (const [leagueId, league] of byLeague) {
    const { leagueName, defaultPool, isCurrent, events } = league;
    let firstEventDate: string | null = null;
    let latestEventDate: string | null = null;
    let totalWins = 0;
    let totalLosses = 0;
    for (const event of events) {
      if (!firstEventDate || event.eventDate < firstEventDate) firstEventDate = event.eventDate;
      if (!latestEventDate || event.eventDate > latestEventDate) latestEventDate = event.eventDate;
      totalWins += event.wins;
      totalLosses += event.losses;
    }
    leagues.push({
      leagueId, leagueName, defaultPool, isCurrent, firstEventDate, latestEventDate,
      eventsPlayed: events.length, totalWins, totalLosses,
      ...frameAndPlacementStats(events, league.frames),
      makeRateByDistance: makeRates(league.frames, byEntry),
    });
  }

  leagues.sort((a, b) =>
    Number(b.isCurrent) - Number(a.isCurrent) ||
    (b.latestEventDate ?? '').localeCompare(a.latestEventDate ?? '') ||
    a.leagueName.localeCompare(b.leagueName)
  );
  return { leagues, makeRateByDistance: makeRates(frames, byEntry) };
}

function makeRates(
  frames: playerStatsRepo.FrameResultData[],
  byEntry: Map<string, playerStatsRepo.EventParticipation>
) {
  const distances = new Map<number, PlayerMakeRateByDistance>();
  for (const frame of frames) {
    if (!byEntry.get(frame.eventPlayerId)!.puttCountsReliable) continue;
    const distanceFt = frame.distanceFt;
    const rate = distances.get(distanceFt) ?? { distanceFt, puttsMade: 0, puttsAttempted: 0 };
    rate.puttsMade += frame.puttsMade;
    rate.puttsAttempted += 3;
    distances.set(distanceFt, rate);
  }
  return [...distances.values()].filter(rate => rate.puttsAttempted >= 30)
    .sort((a, b) => a.distanceFt - b.distanceFt);
}

function buildEventHistory(
  participations: playerStatsRepo.EventParticipation[],
  teamInfoMap: Map<string, playerStatsRepo.TeamInfo>,
  matchRecordsByTeam: Map<string, { wins: number; losses: number }>,
  placements: playerStatsRepo.EventPlacementData[]
): PlayerEventHistory[] {
  const placementMap = new Map<string, number>();
  for (const p of placements) {
    placementMap.set(`${p.eventId}:${p.teamId}`, p.placement);
  }

  return participations.map((ep) => {
    const teamInfo = teamInfoMap.get(ep.eventPlayerId);
    const teamId = teamInfo?.teamId;
    // matchRecordsByTeam is keyed by "eventId:teamId" to track per-event records
    const record = teamId ? matchRecordsByTeam.get(`${ep.eventId}:${teamId}`) : undefined;
    const placement = teamId ? placementMap.get(`${ep.eventId}:${teamId}`) : undefined;

    return {
      eventId: ep.eventId,
      eventDate: ep.eventDate,
      leagueId: ep.leagueId,
      leagueName: ep.leagueName,
      eventLocation: ep.location,
      pool: ep.pool,
      placement: placement ?? null,
      wins: record?.wins ?? 0,
      losses: record?.losses ?? 0,
      teammateId: teamInfo?.teammatePlayerId ?? null,
      teammateName: teamInfo?.teammateName ?? null,
      teammates: teamInfo?.teammates ?? [],
      seed: teamInfo?.seed ?? null,
    };
  });
}

function buildOngoingEvents(
  participations: playerStatsRepo.EventParticipation[],
  teamInfoMap: Map<string, playerStatsRepo.TeamInfo>
): PlayerOngoingEvent[] {
  return participations.map((ep) => {
    const teamInfo = teamInfoMap.get(ep.eventPlayerId);

    return {
      eventId: ep.eventId,
      eventDate: ep.eventDate,
      leagueId: ep.leagueId,
      leagueName: ep.leagueName,
      eventLocation: ep.location,
      eventStatus: ep.eventStatus,
      pool: ep.pool,
      teammateId: teamInfo?.teammatePlayerId ?? null,
      teammateName: teamInfo?.teammateName ?? null,
      teammates: teamInfo?.teammates ?? [],
      seed: teamInfo?.seed ?? null,
    };
  });
}

function calculateStatistics(
  history: PlayerEventHistory[],
  matchRecordsByTeam: Map<string, { wins: number; losses: number }>,
  frameResults: playerStatsRepo.FrameResultData[]
): PlayerStatistics {
  let totalWins = 0;
  let totalLosses = 0;

  for (const record of matchRecordsByTeam.values()) {
    totalWins += record.wins;
    totalLosses += record.losses;
  }

  const totalMatches = totalWins + totalLosses;
  const winRate = totalMatches > 0 ? totalWins / totalMatches : 0;

  return {
    eventsPlayed: history.length, totalWins, totalLosses, winRate,
    ...frameAndPlacementStats(history, frameResults),
  };
}

function frameAndPlacementStats(
  history: PlayerEventHistory[],
  frameResults: playerStatsRepo.FrameResultData[]
) {
  // Calculate PFA
  let perFrameAverage: number | null = null;
  if (frameResults.length > 0) {
    const totalPoints = frameResults.reduce((sum, fr) => sum + fr.pointsEarned, 0);
    perFrameAverage = totalPoints / frameResults.length;
  }

  // Calculate perfect matches
  const perfectMatches = calculatePerfectMatches(frameResults);

  // Calculate placement stats
  let firstPlaceFinishes = 0;
  let topThreeFinishes = 0;

  for (const { placement } of history) {
    if (placement === 1) firstPlaceFinishes++;
    if (placement && placement <= 3) topThreeFinishes++;
  }

  return { perFrameAverage, perfectMatches, firstPlaceFinishes, topThreeFinishes };
}

/**
 * A "perfect match" is when a player made 3 putts on every frame of that match
 */
function calculatePerfectMatches(frameResults: playerStatsRepo.FrameResultData[]): number {
  const framesByMatch = new Map<number, playerStatsRepo.FrameResultData[]>();

  for (const fr of frameResults) {
    if (fr.bracketMatchId === null) continue;
    if (!framesByMatch.has(fr.bracketMatchId)) {
      framesByMatch.set(fr.bracketMatchId, []);
    }
    framesByMatch.get(fr.bracketMatchId)!.push(fr);
  }

  let perfectCount = 0;

  for (const [, frames] of framesByMatch) {
    if (frames.length > 0 && frames.every((f) => f.puttsMade === 3)) {
      perfectCount++;
    }
  }

  return perfectCount;
}
