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

/**
 * Get complete player profile with statistics and event history
 */
export async function getPlayerProfile(playerNumber: number): Promise<PlayerProfile> {
  const { pg } = authorizePublicRead();
  const viewer = await getViewer();

  const player = await playerStatsRepo.getPlayerByNumber(pg, playerNumber);
  if (!player) {
    throw new NotFoundError('Player not found');
  }

  const [{ participations: eventParticipations, teamInfoMap }, pools] = await Promise.all([
    playerStatsRepo.getPlayerParticipations(pg, player.id, viewer?.id ?? null, viewer?.isSiteAdmin ?? false),
    playerStatsRepo.getLeaguePools(pg, player.id),
  ]);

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

  const statistics = calculateStatistics(
    completedParticipations,
    matchRecordsByTeam,
    frameResults,
    placements,
    teamInfoMap
  );

  return {
    player,
    ...leagueBreakdown(pools, eventParticipations, eventHistory, frameResults),
    statistics,
    eventHistory,
    ongoingEvents,
  };
}

function leagueBreakdown(
  pools: Awaited<ReturnType<typeof playerStatsRepo.getLeaguePools>>,
  entries: playerStatsRepo.EventParticipation[],
  history: PlayerEventHistory[],
  frames: playerStatsRepo.FrameResultData[]
) {
  const byLeague = new Map<string, PlayerLeagueStatistics>();
  for (const league of [...pools, ...entries]) {
    const { leagueId, leagueName } = league;
    if (!byLeague.has(leagueId)) {
      byLeague.set(leagueId, {
        leagueId, leagueName, eventsPlayed: 0, totalWins: 0, totalLosses: 0,
        defaultPool: 'defaultPool' in league ? league.defaultPool : null, perFrameAverage: null,
      });
    }
  }
  for (const event of history) {
    const row = byLeague.get(event.leagueId)!;
    row.eventsPlayed++;
    row.totalWins += event.wins;
    row.totalLosses += event.losses;
  }

  const byEntry = new Map(entries.map(entry => [entry.eventPlayerId, entry]));
  const totals = new Map<string, { points: number; frames: number }>();
  const distances = new Map<number, PlayerMakeRateByDistance>();
  for (const frame of frames) {
    const entry = byEntry.get(frame.eventPlayerId)!;
    const total = totals.get(entry.leagueId) ?? { points: 0, frames: 0 };
    total.points += frame.pointsEarned;
    total.frames++;
    totals.set(entry.leagueId, total);
    if (!entry.puttCountsReliable) continue;
    const distanceFt = frame.distanceFt;
    const rate = distances.get(distanceFt) ?? { distanceFt, puttsMade: 0, puttsAttempted: 0 };
    rate.puttsMade += frame.puttsMade;
    rate.puttsAttempted += 3;
    distances.set(distanceFt, rate);
  }
  for (const [id, total] of totals) byLeague.get(id)!.perFrameAverage = total.points / total.frames;
  return {
    leagues: [...byLeague.values()].sort((a, b) => b.eventsPlayed - a.eventsPlayed || a.leagueName.localeCompare(b.leagueName)),
    makeRateByDistance: [...distances.values()].filter(rate => rate.puttsAttempted >= 30)
      .sort((a, b) => a.distanceFt - b.distanceFt),
  };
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
      seed: teamInfo?.seed ?? null,
    };
  });
}

function calculateStatistics(
  participations: playerStatsRepo.EventParticipation[],
  matchRecordsByTeam: Map<string, { wins: number; losses: number }>,
  frameResults: playerStatsRepo.FrameResultData[],
  placements: playerStatsRepo.EventPlacementData[],
  teamInfoMap: Map<string, playerStatsRepo.TeamInfo>
): PlayerStatistics {
  const eventsPlayed = participations.length;

  let totalWins = 0;
  let totalLosses = 0;

  for (const record of matchRecordsByTeam.values()) {
    totalWins += record.wins;
    totalLosses += record.losses;
  }

  const totalMatches = totalWins + totalLosses;
  const winRate = totalMatches > 0 ? totalWins / totalMatches : 0;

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

  const placementMap = new Map<string, number>();
  for (const p of placements) {
    placementMap.set(`${p.eventId}:${p.teamId}`, p.placement);
  }

  for (const p of participations) {
    const teamInfo = teamInfoMap.get(p.eventPlayerId);
    if (teamInfo) {
      const placement = placementMap.get(`${p.eventId}:${teamInfo.teamId}`);
      if (placement === 1) {
        firstPlaceFinishes++;
        topThreeFinishes++;
      } else if (placement && placement <= 3) {
        topThreeFinishes++;
      }
    }
  }

  return {
    eventsPlayed,
    totalWins,
    totalLosses,
    winRate,
    perFrameAverage,
    perfectMatches,
    firstPlaceFinishes,
    topThreeFinishes,
  };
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
