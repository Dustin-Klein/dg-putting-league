import 'server-only';
import { Status } from 'brackets-model';
import { stageFormat } from '@/lib/brackets/format';
import { getRoundName } from '@/lib/brackets/round-names';
import type { Executor } from '@/lib/db/tx';
import { NotFoundError } from '@/lib/errors';
import * as bracketDb from '@/lib/repositories/bracket-repository.db';
import { getEventById, type EventData } from '@/lib/repositories/event-repository.db';
import { getScoredFramesForMatches, type ScoredFrameResult } from '@/lib/repositories/frame-repository.db';
import { getLanesForEvent } from '@/lib/repositories/lane-repository.db';
import { getLeagueById } from '@/lib/repositories/league-repository.db';
import { getPublicTeamsForEvent } from '@/lib/repositories/team-repository.db';
import { authorizeEventView } from '@/lib/services/auth';
import { PUTTS_PER_FRAME } from '@/lib/services/event-stats/metrics';
import type { Lane } from '@/lib/types/bracket';
import type { BoardEvent, LaneBoard, LaneBoardFrame, LaneBoardMatch, LaneBoardSide } from '@/lib/types/lane-board';
import { getOnDeckMatchIds, type QueuedMatch } from '@/lib/utils/match-queue';
import { withoutUnusedGrandFinalReset } from './bracket-service';

type Opponent = { id?: number | null; score?: number } | null;

interface EventPlay {
  lanes: Lane[];
  matchByLane: Map<string, LaneBoardMatch>;
  onDeck: LaneBoard['on_deck'];
}

/** Every lane of an event in bracket play, with each player's score per frame. */
export async function getPublicLaneBoard(eventId: string): Promise<LaneBoard> {
  const { pg } = await authorizeEventView(eventId, 'bracket');
  const event = await getEventById(pg, eventId);
  if (!event) throw new NotFoundError('Event not found');

  const boardEvent: BoardEvent = event.link_type === 'second_chance' ? 'second_chance' : 'main';
  const [league, play] = await Promise.all([
    getLeagueById(pg, event.league_id),
    // Admins may view an event in any phase, but the board only ever holds bracket play.
    event.status === 'bracket' ? loadEventPlay(pg, event, boardEvent) : null,
  ]);
  if (!league) throw new NotFoundError('League not found');

  return {
    title: league.name,
    event: boardEvent,
    event_status: event.status,
    partner_event_id: null,
    lanes: (play?.lanes ?? [])
      .map((lane) => ({
        id: lane.id,
        label: lane.label,
        maintenance: lane.status === 'maintenance',
        lent: null,
        match: play?.matchByLane.get(lane.id) ?? null,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
    on_deck: play?.onDeck ?? [],
  };
}

async function loadEventPlay(ex: Executor, event: EventData, boardEvent: BoardEvent): Promise<EventPlay> {
  const [structure, teams, lanes] = await Promise.all([
    bracketDb.fetchBracketStructure(ex, event.id),
    getPublicTeamsForEvent(ex, event.id),
    getLanesForEvent(ex, event.id),
  ]);
  if (!structure) throw new NotFoundError('Bracket not found for this event');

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
        name: member.event_player.player.full_name,
      })),
    ])
  );
  const side = (opponent: Opponent): LaneBoardSide => ({
    score: opponent?.score ?? null,
    players: playersByParticipant.get(Number(opponent?.id)) ?? [],
  });
  const sides = (match: QueuedMatch): [LaneBoardSide, LaneBoardSide] => [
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
    onDeck: onDeckIds.map((id, index) => {
      const [first, second] = sides(matchById.get(id)!);
      return {
        event: boardEvent,
        position: index === 0 ? 1 : 2,
        teams: [first.players.map((p) => p.name), second.players.map((p) => p.name)],
      };
    }),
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
