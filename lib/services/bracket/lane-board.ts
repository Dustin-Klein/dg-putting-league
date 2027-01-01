import 'server-only';
import { Status } from 'brackets-model';
import { stageFormat } from '@/lib/brackets/format';
import { getRoundName } from '@/lib/brackets/round-names';
import type { Executor } from '@/lib/db/tx';
import { NotFoundError } from '@/lib/errors';
import * as bracketDb from '@/lib/repositories/bracket-repository.db';
import { getEventById, type EventData } from '@/lib/repositories/event-repository.db';
import { getScoredFramesForMatches, type ScoredFrameResult } from '@/lib/repositories/frame-repository.db';
import { getLanesForEvent, getLanesLentOut } from '@/lib/repositories/lane-repository.db';
import { getLeagueById } from '@/lib/repositories/league-repository.db';
import { getPublicTeamsForEvent } from '@/lib/repositories/team-repository.db';
import { authorizeEventView } from '@/lib/services/auth';
import { PUTTS_PER_FRAME } from '@/lib/services/event-stats/metrics';
import { loanPair } from '@/lib/services/lane';
import type { Lane } from '@/lib/types/bracket';
import type {
  BoardEvent, LaneBoard, LaneBoardFrame, LaneBoardMatch, LaneBoardOnDeck, LaneBoardPlayer, LaneBoardSide,
} from '@/lib/types/lane-board';
import { rosterShortNames } from '@/lib/utils/lane-scorecard';
import { getOnDeckMatchIds, type QueuedMatch } from '@/lib/utils/match-queue';
import { withoutUnusedGrandFinalReset } from './bracket-service';

type Opponent = { id?: number | null; score?: number } | null;

type Sides = LaneBoardMatch['sides'];

interface EventPlay {
  /** Players of every team, on a lane or not. */
  roster: LaneBoardPlayer[];
  lanes: Lane[];
  matchByLane: Map<string, LaneBoardMatch>;
  onDeck: (Pick<LaneBoardOnDeck, 'event' | 'position'> & { sides: Sides })[];
}

/**
 * Every lane of a main event and its second chance, from either one's ID, with each player's score
 * per frame. Only events in bracket play contribute matches, so the board never holds private data.
 */
export async function getPublicLaneBoard(eventId: string): Promise<LaneBoard> {
  const { pg } = await authorizeEventView(eventId, 'bracket');
  const event = await getEventById(pg, eventId);
  if (!event) throw new NotFoundError('Event not found');

  const [league, pair] = await Promise.all([getLeagueById(pg, event.league_id), loanPair(pg, eventId)]);
  if (!league) throw new NotFoundError('League not found');

  const boardEvent: BoardEvent = pair?.childId === eventId ? 'second_chance' : 'main';
  const partnerRole: BoardEvent = boardEvent === 'main' ? 'second_chance' : 'main';
  const partnerId = pair && (boardEvent === 'main' ? pair.childId : pair.parentId);
  const partner = partnerId ? await getEventById(pg, partnerId) : null;

  // The caller is authorized for the requested event only; loadEventPlay's status check covers the partner.
  const [play, partnerPlay, lentOut] = await Promise.all([
    loadEventPlay(pg, event, boardEvent),
    partner && loadEventPlay(pg, partner, partnerRole),
    pair ? getLanesLentOut(pg, pair.parentId) : [],
  ]);
  if (event.status === 'bracket' && !play) throw new NotFoundError('Bracket not found for this event');

  const [main, secondChance] = boardEvent === 'main' ? [play, partnerPlay] : [partnerPlay, play];
  const plays = [main, secondChance].filter((p) => p !== null);
  const loans = new Map(lentOut.map((lane) => [lane.id, lane.after_match ? 'after_match' : 'now'] as const));
  // Keyed by ID: a lane lent after its match is both the main event's and lent out.
  const lanes = new Map<string, Pick<Lane, 'id' | 'label' | 'status'>>(
    [...(main ? [...main.lanes, ...lentOut] : []), ...(secondChance?.lanes ?? [])].map((lane) => [lane.id, lane])
  );
  // From both events' whole rosters, so a name stays the same as matches come and go.
  const shortNames = rosterShortNames(plays.flatMap(({ roster }) => roster));
  const named = (side: LaneBoardSide): LaneBoardSide => ({
    ...side,
    players: side.players.map((player) => ({ ...player, short_name: shortNames.get(player.player_id) })),
  });
  const matchOn = (laneId: string): LaneBoardMatch | null => {
    const match = main?.matchByLane.get(laneId) ?? secondChance?.matchByLane.get(laneId);
    return match ? { ...match, sides: [named(match.sides[0]), named(match.sides[1])] } : null;
  };

  return {
    title: league.name,
    event: boardEvent,
    event_status: event.status,
    partner_event_id: partner && partnerPlay ? partner.id : null,
    lanes: [...lanes.values()]
      .map((lane) => ({
        id: lane.id,
        label: lane.label,
        maintenance: lane.status === 'maintenance',
        lent: loans.get(lane.id) ?? null,
        match: matchOn(lane.id),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
    on_deck: plays.flatMap((p) => (plays.length > 1 ? p.onDeck.slice(0, 1) : p.onDeck)).map(({ event, position, sides }) => {
      const [first, second] = sides.map((side) => named(side).players);
      return {
        event,
        position,
        teams: [first.map((p) => p.name), second.map((p) => p.name)],
        short_teams: [first.map((p) => p.short_name ?? p.name), second.map((p) => p.short_name ?? p.name)],
        player_numbers: [first.map((p) => p.player_number ?? null), second.map((p) => p.player_number ?? null)],
      };
    }),
  };
}

/** Null unless the event itself is in bracket play and has a bracket. */
async function loadEventPlay(ex: Executor, event: EventData, boardEvent: BoardEvent): Promise<EventPlay | null> {
  if (event.status !== 'bracket') return null;
  const [structure, teams, lanes] = await Promise.all([
    bracketDb.fetchBracketStructure(ex, event.id),
    getPublicTeamsForEvent(ex, event.id),
    getLanesForEvent(ex, event.id),
  ]);
  if (!structure) return null;

  const { rounds, matches } = withoutUnusedGrandFinalReset(structure, event.double_grand_final);
  const queue: QueuedMatch[] = matches;
  const onLanes = queue.filter((match) => match.lane_id != null && match.status < Status.Completed);
  const framesByMatch = groupFrames(await getScoredFramesForMatches(ex, onLanes.map((match) => Number(match.id))));

  const teamById = new Map(teams.map((team) => [team.id, team]));
  const playersByParticipant = new Map(
    structure.participants.map((participant) => [
      Number(participant.id),
      (teamById.get(participant.team_id ?? '')?.team_members ?? []).map((member) => ({
        id: member.event_player_id,
        player_id: member.event_player.player_id,
        player_number: member.event_player.player.player_number,
        name: member.event_player.player.full_name,
      })),
    ])
  );
  const side = (opponent: Opponent): LaneBoardSide => ({
    score: opponent?.score ?? null,
    players: playersByParticipant.get(Number(opponent?.id)) ?? [],
  });
  const sides = (match: QueuedMatch): Sides => [
    side(match.opponent1 as Opponent),
    side(match.opponent2 as Opponent),
  ];

  const format = stageFormat(structure.stage.type);
  const roundName = (match: QueuedMatch): string => {
    const group = structure.groups.find((g) => g.id === match.group_id);
    const round = rounds.find((r) => r.id === match.round_id);
    if (!group || !round) return '';
    const groupRounds = rounds
      .filter((r) => r.group_id === group.id)
      .map((r) => ({ id: r.id, matches: matches.filter((m) => m.round_id === r.id) }));
    return getRoundName(format, group, groupRounds, round);
  };

  const matchById = new Map(queue.map((match) => [match.id, match]));
  const onDeckIds = [...getOnDeckMatchIds(queue, rounds, lanes, event.status)].slice(0, 2);

  return {
    roster: [...playersByParticipant.values()].flat(),
    lanes,
    matchByLane: new Map(
      onLanes.map((match) => [
        match.lane_id!,
        {
          id: Number(match.id),
          event: boardEvent,
          status: match.status === Status.Running ? 'playing' : 'called',
          round_name: roundName(match),
          regulation_frames: event.bracket_frame_count,
          sides: sides(match),
          frames: framesByMatch.get(Number(match.id)) ?? [],
        },
      ])
    ),
    onDeck: onDeckIds.map((id, index) => ({
      event: boardEvent,
      position: index === 0 ? 1 : 2,
      sides: sides(matchById.get(id)!),
    })),
  };
}

/** Rows arrive in frame order. */
function groupFrames(rows: ScoredFrameResult[]): Map<number, LaneBoardFrame[]> {
  const byMatch = new Map<number, LaneBoardFrame[]>();
  for (const row of rows) {
    let frames = byMatch.get(row.bracket_match_id);
    if (!frames) byMatch.set(row.bracket_match_id, (frames = []));
    let frame = frames.at(-1);
    if (frame?.number !== row.frame_number) {
      frame = { number: row.frame_number, overtime: row.is_overtime, scores: {} };
      frames.push(frame);
    }
    frame.scores[row.event_player_id] = {
      points: row.points_earned,
      perfect: row.putts_made === PUTTS_PER_FRAME,
    };
  }
  return byMatch;
}
