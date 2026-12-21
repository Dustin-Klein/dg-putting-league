import { eliminatedTeamIds } from './elimination';
import { type BracketFormat, groupRole } from './format';

export interface PlacementGroup {
  id: number;
  number: number;
}

export interface PlacementRound {
  id: number;
  group_id: number;
  number: number;
}

export interface PlacementOpponent {
  id?: number | null;
  result?: string;
}

export interface PlacementMatch {
  id: number;
  round_id: number;
  status: number;
  opponent1: PlacementOpponent | null;
  opponent2: PlacementOpponent | null;
}

export interface PlacementParticipant {
  id: number;
  team_id: string | null;
  seed?: number | null;
}

export interface ComputedEventPlacement {
  eventId: string;
  teamId: string;
  placement: number;
}

export interface EventPlacementInput {
  eventId: string;
  format?: BracketFormat;
  groups: PlacementGroup[];
  rounds: PlacementRound[];
  matches: PlacementMatch[];
  participants: PlacementParticipant[];
}

/** A completed match with a recorded result, reduced to what placement needs. */
export interface DecidedMatch {
  id: number;
  groupNumber: number;
  roundNumber: number;
  /** The highest-numbered round of its group in the generated structure. */
  isLastRoundOfGroup: boolean;
  winnerTeamId?: string;
  loserTeamId?: string;
  loserSlot?: 'opponent1' | 'opponent2';
}

/**
 * A placement plus the match that decided it (the team's last win, or its eliminating
 * loss). `decidedBy` is null for a team still in an undecided bracket.
 */
export interface DetailedPlacement extends ComputedEventPlacement {
  decidedBy: DecidedMatch | null;
  won: boolean;
}

/**
 * Placements from decided matches, best first; one distinct placement per team, so
 * losers of the same round are ordered by input order.
 *
 * Double elimination: grand-final teams (latest round first), then `liveTeamIds`, then
 * losers of the losers bracket and winners bracket by descending round. Single
 * elimination: the final's winner and loser, `liveTeamIds`, the third-place match's
 * winner and loser, then losers by descending round.
 *
 * `liveTeamIds` are the teams still in an undecided bracket, best first.
 */
export function placeDecidedMatchesDetailed(
  eventId: string,
  format: BracketFormat,
  matches: readonly DecidedMatch[],
  liveTeamIds: readonly string[] = []
): DetailedPlacement[] {
  const placements: DetailedPlacement[] = [];
  const placed = new Set<string>();
  const add = (teamId: string | undefined, decidedBy: DecidedMatch | null, won: boolean): void => {
    if (!teamId || placed.has(teamId)) return;
    placed.add(teamId);
    placements.push({ eventId, teamId, placement: placements.length + 1, decidedBy, won });
  };
  const inRole = (role: ReturnType<typeof groupRole>) =>
    matches.filter((match) => groupRole(format, match.groupNumber) === role);
  const addWinnerThenLoser = (decided: readonly DecidedMatch[]) => {
    for (const match of [...decided].sort((a, b) => b.roundNumber - a.roundNumber || b.id - a.id)) {
      add(match.winnerTeamId, match, true);
      add(match.loserTeamId, match, false);
    }
  };
  const addLiveTeams = () => liveTeamIds.forEach((teamId) => add(teamId, null, false));
  const addLosersByRound = (decided: readonly DecidedMatch[]) => {
    const rounds = [...new Set(decided.map((match) => match.roundNumber))].sort((a, b) => b - a);
    for (const round of rounds) {
      for (const match of decided.filter((candidate) => candidate.roundNumber === round)) {
        add(match.loserTeamId, match, false);
      }
    }
  };

  if (format === 'single_elimination') {
    const main = inRole('main');
    addWinnerThenLoser(main.filter((match) => match.isLastRoundOfGroup));
    addLiveTeams();
    addWinnerThenLoser(inRole('third_place'));
    addLosersByRound(main);
  } else {
    addWinnerThenLoser(inRole('grand_final'));
    addLiveTeams();
    addLosersByRound(inRole('losers'));
    addLosersByRound(inRole('winners'));
  }
  return placements;
}

export function placeDecidedMatches(
  eventId: string,
  format: BracketFormat,
  matches: readonly DecidedMatch[]
): ComputedEventPlacement[] {
  return placeDecidedMatchesDetailed(eventId, format, matches)
    .map(({ eventId: id, teamId, placement }) => ({ eventId: id, teamId, placement }));
}

/**
 * The format a generated stage is played as. brackets-manager gives a two-team
 * double elimination one match and no grand final, so its winner takes the bracket.
 */
export function playedFormat(format: BracketFormat, matches: readonly unknown[]): BracketFormat {
  return matches.length === 1 ? 'single_elimination' : format;
}

function isDecided(match: { status: number }): boolean {
  return match.status === 4 || match.status === 5;
}

/** Decided matches of a stored bracket. Completed includes archived matches (4/5). */
export function decidedMatchesOf({
  groups,
  rounds,
  matches,
  participants,
}: Omit<EventPlacementInput, 'eventId' | 'format'>): DecidedMatch[] {
  const teamByParticipant = new Map(
    participants
      .filter((participant): participant is PlacementParticipant & { team_id: string } => participant.team_id !== null)
      .map((participant) => [participant.id, participant.team_id])
  );
  const groupNumberById = new Map(groups.map((group) => [group.id, group.number]));
  const lastRoundByGroup = new Map<number, number>();
  for (const round of rounds) {
    lastRoundByGroup.set(round.group_id, Math.max(lastRoundByGroup.get(round.group_id) ?? 0, round.number));
  }
  const roundById = new Map(rounds.map((round) => [round.id, round]));

  const decided: DecidedMatch[] = [];
  for (const match of matches) {
    if (!isDecided(match)) continue;
    const round = roundById.get(match.round_id);
    const groupNumber = round ? groupNumberById.get(round.group_id) : undefined;
    if (!round || groupNumber === undefined) continue;
    const team = (opponent: PlacementOpponent | null) =>
      opponent?.id == null ? undefined : teamByParticipant.get(opponent.id);
    const opponent1Won = match.opponent1?.result === 'win';
    const opponent2Won = match.opponent2?.result === 'win';
    decided.push({
      id: match.id,
      groupNumber,
      roundNumber: round.number,
      isLastRoundOfGroup: lastRoundByGroup.get(round.group_id) === round.number,
      winnerTeamId: opponent1Won ? team(match.opponent1) : opponent2Won ? team(match.opponent2) : undefined,
      loserTeamId: opponent1Won ? team(match.opponent2) : opponent2Won ? team(match.opponent1) : undefined,
      loserSlot: opponent1Won ? 'opponent2' : opponent2Won ? 'opponent1' : undefined,
    });
  }
  return decided;
}

/**
 * Teams still in the bracket, best first: fewer losses, then the furthest round they
 * hold a slot in, then seed. Empty once the final (or a grand final) has a winner.
 */
function rankLiveTeams(
  format: BracketFormat,
  { groups, rounds, matches, participants }: Omit<EventPlacementInput, 'eventId' | 'format'>,
  decided: readonly DecidedMatch[]
): string[] {
  const finalWon = decided.some((match) => {
    const role = groupRole(format, match.groupNumber);
    return match.winnerTeamId !== undefined &&
      (role === 'grand_final' || (role === 'main' && match.isLastRoundOfGroup));
  });
  if (finalWon) return [];

  // No grand final has a winner here, so whether it could be reset doesn't matter.
  const eliminated = eliminatedTeamIds(format, true, decided);
  const losses = new Map<string, number>();
  for (const { loserTeamId } of decided) {
    if (loserTeamId) losses.set(loserTeamId, (losses.get(loserTeamId) ?? 0) + 1);
  }

  const groupNumberById = new Map(groups.map((group) => [group.id, group.number]));
  const roundById = new Map(rounds.map((round) => [round.id, round]));
  const furthest = new Map<number, { group: number; round: number }>();
  for (const match of matches) {
    const round = roundById.get(match.round_id);
    const group = round && groupNumberById.get(round.group_id);
    if (!round || group === undefined) continue;
    for (const id of [match.opponent1?.id, match.opponent2?.id]) {
      if (id == null) continue;
      const best = furthest.get(id);
      // Double-elimination groups are numbered winners, losers, grand final.
      if (!best || group > best.group || (group === best.group && round.number > best.round)) {
        furthest.set(id, { group, round: round.number });
      }
    }
  }

  return participants
    .flatMap(({ id, team_id, seed }) => team_id === null || eliminated.has(team_id) ? [] : [{
      teamId: team_id,
      losses: losses.get(team_id) ?? 0,
      group: furthest.get(id)?.group ?? 0,
      round: furthest.get(id)?.round ?? 0,
      seed: seed ?? Number.MAX_SAFE_INTEGER,
      id,
    }])
    .sort((a, b) =>
      a.losses - b.losses || b.group - a.group || b.round - a.round || a.seed - b.seed || a.id - b.id)
    .map((team) => team.teamId);
}

/** Placements of a stored bracket (all its matches), with every team ranked while it is undecided. */
export function computeDetailedPlacements({
  eventId,
  format: stageFormat = 'double_elimination',
  ...bracket
}: EventPlacementInput): DetailedPlacement[] {
  const format = playedFormat(stageFormat, bracket.matches);
  const decided = decidedMatchesOf(bracket);
  return placeDecidedMatchesDetailed(eventId, format, decided, rankLiveTeams(format, bracket, decided));
}

/** Pure bracket-to-placement calculation. */
export function computeEventPlacements(input: EventPlacementInput): ComputedEventPlacement[] {
  return computeDetailedPlacements(input)
    .map(({ eventId, teamId, placement }) => ({ eventId, teamId, placement }));
}

export interface GrandFinalMatch {
  roundNumber: number;
  status: number;
  opponent1: PlacementOpponent | null;
  opponent2: PlacementOpponent | null;
}

function hasRecordedResult(match: GrandFinalMatch | undefined): boolean {
  return Boolean(
    match &&
      (match.status === 4 || match.status === 5) &&
      (match.opponent1?.result === 'win' || match.opponent2?.result === 'win')
  );
}

/** Double elimination: decided once the grand final (and its reset, if needed) has a result. */
export function isBracketDecided(
  grandFinalMatches: GrandFinalMatch[],
  doubleGrandFinal: boolean
): boolean {
  const first = grandFinalMatches.find((match) => match.roundNumber === 1);
  if (!hasRecordedResult(first)) return false;
  if (doubleGrandFinal && first?.opponent2?.result === 'win') {
    return hasRecordedResult(grandFinalMatches.find((match) => match.roundNumber === 2));
  }
  return true;
}

/**
 * Single elimination: decided once the final and, if one was generated, the
 * third-place match have results. Reads the generated structure, not event settings.
 */
export function isSingleEliminationDecided(
  groups: PlacementGroup[],
  rounds: PlacementRound[],
  matches: PlacementMatch[]
): boolean {
  const main = groups.find((group) => groupRole('single_elimination', group.number) === 'main');
  if (!main) return false;
  const mainRounds = rounds.filter((round) => round.group_id === main.id);
  if (mainRounds.length === 0) return false;
  const finalRound = mainRounds.reduce((last, round) => (round.number > last.number ? round : last));
  const thirdPlaceGroupIds = new Set(
    groups.filter((group) => groupRole('single_elimination', group.number) === 'third_place').map((group) => group.id)
  );
  const thirdPlaceRoundIds = new Set(
    rounds.filter((round) => thirdPlaceGroupIds.has(round.group_id)).map((round) => round.id)
  );
  const required = matches.filter(
    (match) => match.round_id === finalRound.id || thirdPlaceRoundIds.has(match.round_id)
  );
  // A BYE slot is SQL NULL; such a match is never played (e.g. third place with three teams).
  const isBye = (match: PlacementMatch) => match.opponent1 === null || match.opponent2 === null;
  return required.length > 0 && required.every(
    (match) => isBye(match) || hasRecordedResult({ ...match, roundNumber: 0 })
  );
}
