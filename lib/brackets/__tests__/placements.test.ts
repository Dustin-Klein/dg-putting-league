import { BracketsManager } from 'brackets-manager';
import { Status } from 'brackets-model';
import { MemoryBracketStorage } from '@/lib/services/bracket/memory-bracket-storage';
import {
  computeDetailedPlacements,
  computeEventPlacements,
  isSingleEliminationDecided,
  placeDecidedMatchesDetailed,
  playedFormat,
  type EventPlacementInput,
  type PlacementMatch,
} from '../placements';

/**
 * An 8-team single-elimination bracket: group 1 rounds 1-3 (QF, SF, F), optional
 * group 2 third-place match. Participant n is team-n; the lower id always wins.
 */
function eightTeamBracket({ thirdPlace = false, playFinal = true, playThird = true } = {}) {
  const groups = [{ id: 1, number: 1 }, ...(thirdPlace ? [{ id: 2, number: 2 }] : [])];
  const rounds = [
    { id: 11, group_id: 1, number: 1 },
    { id: 12, group_id: 1, number: 2 },
    { id: 13, group_id: 1, number: 3 },
    ...(thirdPlace ? [{ id: 21, group_id: 2, number: 1 }] : []),
  ];
  let nextId = 1;
  const played = (round_id: number, a: number, b: number): PlacementMatch => ({
    id: nextId++,
    round_id,
    status: 4,
    opponent1: { id: a, result: a < b ? 'win' : 'loss' },
    opponent2: { id: b, result: a < b ? 'loss' : 'win' },
  });
  const pending = (round_id: number, a: number, b: number): PlacementMatch => ({
    id: nextId++, round_id, status: 2, opponent1: { id: a }, opponent2: { id: b },
  });
  const matches = [
    played(11, 1, 8), played(11, 4, 5), played(11, 2, 7), played(11, 3, 6),
    played(12, 1, 4), played(12, 2, 3),
    playFinal ? played(13, 1, 2) : pending(13, 1, 2),
    ...(thirdPlace ? [playThird ? played(21, 4, 3) : pending(21, 4, 3)] : []),
  ];
  const participants = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, team_id: `team-${i + 1}` }));
  return { eventId: 'event-1', format: 'single_elimination' as const, groups, rounds, matches, participants };
}

const teamOrder = (placements: Array<{ teamId: string }>) => placements.map((placement) => placement.teamId);

describe('computeEventPlacements (single elimination)', () => {
  it('places the champion first, the finalist second, then losers by round', () => {
    expect(teamOrder(computeEventPlacements(eightTeamBracket()))).toEqual([
      'team-1', 'team-2', 'team-4', 'team-3', 'team-8', 'team-5', 'team-7', 'team-6',
    ]);
  });

  it('places the third-place match winner and loser third and fourth', () => {
    const placements = computeEventPlacements(eightTeamBracket({ thirdPlace: true }));
    expect(teamOrder(placements).slice(0, 4)).toEqual(['team-1', 'team-2', 'team-3', 'team-4']);
    expect(placements.map((placement) => placement.placement)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('places the unbeaten finalists first, by seed, while the final is unplayed', () => {
    const bracket = eightTeamBracket({ playFinal: false });
    const participants = bracket.participants.map((p) => ({ ...p, seed: 9 - p.id }));
    expect(teamOrder(computeEventPlacements({ ...bracket, participants }))).toEqual([
      'team-2', 'team-1', 'team-4', 'team-3', 'team-8', 'team-5', 'team-7', 'team-6',
    ]);
  });

  it('keeps unbeaten finalists above a decided third-place match', () => {
    const placements = computeEventPlacements(eightTeamBracket({ thirdPlace: true, playFinal: false }));
    expect(teamOrder(placements).slice(0, 4)).toEqual(['team-1', 'team-2', 'team-3', 'team-4']);
  });

  it('places a two-team bracket from its only match', () => {
    const result = computeEventPlacements({
      eventId: 'event-1',
      format: 'single_elimination',
      groups: [{ id: 1, number: 1 }],
      rounds: [{ id: 11, group_id: 1, number: 1 }],
      matches: [{ id: 1, round_id: 11, status: 4, opponent1: { id: 1, result: 'loss' }, opponent2: { id: 2, result: 'win' } }],
      participants: [{ id: 1, team_id: 'team-1' }, { id: 2, team_id: 'team-2' }],
    });
    expect(teamOrder(result)).toEqual(['team-2', 'team-1']);
  });
});

/**
 * A generated double-elimination bracket after its first `count` ready matches. The
 * better (lower) seed wins unless `upsets` lists the match's turn.
 */
async function doubleElimination(teams: number, count: number, upsets: number[] = []): Promise<EventPlacementInput> {
  const storage = new MemoryBracketStorage();
  const manager = new BracketsManager(storage);
  const size = 2 ** Math.ceil(Math.log2(teams));
  await manager.create.stage({
    tournamentId: 1,
    name: 'Bracket',
    type: 'double_elimination',
    seeding: Array.from({ length: size }, (_, i) => (i < teams ? String(i + 1) : null)),
    settings: { grandFinal: 'double', seedOrdering: ['inner_outer'], balanceByes: true },
  });
  const seeds = new Map(storage.dump('participant').map((p) => [Number(p.id), Number(p.name)]));
  for (let turn = 1; turn <= count; turn++) {
    const next = storage.dump('match').find((match) => match.status === Status.Ready);
    if (!next) throw new Error(`No match to play on turn ${turn}`);
    const favoriteFirst = seeds.get(Number(next.opponent1?.id))! < seeds.get(Number(next.opponent2?.id))!;
    const firstWins = favoriteFirst !== upsets.includes(turn);
    await manager.update.match({
      id: next.id,
      opponent1: { result: firstWins ? 'win' : 'loss' },
      opponent2: { result: firstWins ? 'loss' : 'win' },
    });
  }
  return {
    eventId: 'event-1',
    format: 'double_elimination',
    groups: storage.dump('group') as EventPlacementInput['groups'],
    rounds: storage.dump('round') as EventPlacementInput['rounds'],
    matches: storage.dump('match') as EventPlacementInput['matches'],
    // Reversed so an order by seed can't come from the input order.
    participants: [...seeds].reverse().map(([id, seed]) => ({ id, team_id: `team-${seed}`, seed })),
  };
}

describe('computeDetailedPlacements (undecided double elimination)', () => {
  const seedOrder = (input: EventPlacementInput) =>
    computeDetailedPlacements(input).map(({ teamId }) => Number(teamId.replace('team-', '')));

  it('ranks every team by seed before any match is played', async () => {
    expect(seedOrder(await doubleElimination(8, 0))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('puts the four unbeaten teams first after winners round 1', async () => {
    const placements = computeDetailedPlacements(await doubleElimination(8, 4, [1]));
    // Turn 1 is seed 1 against seed 8.
    expect(teamOrder(placements)).toEqual([
      'team-2', 'team-3', 'team-4', 'team-8', 'team-1', 'team-5', 'team-6', 'team-7',
    ]);
    expect(placements.map(({ placement }) => placement)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(placements.every(({ decidedBy }) => decidedBy === null)).toBe(true);
  });

  it('ranks an unbeaten team that reached a later round above a better seed', async () => {
    // Turn 5 is the first winners semifinal: seed 1 against seed 4.
    const input = await doubleElimination(8, 5, [5]);
    expect(seedOrder(input).slice(0, 4)).toEqual([4, 2, 3, 1]);
  });

  it('places teams out of the losers bracket last', async () => {
    // Winners bracket (7 matches), then losers round 1 (2 matches).
    const placements = computeDetailedPlacements(await doubleElimination(8, 9));
    expect(placements).toHaveLength(8);
    expect(placements.slice(0, 6).every(({ decidedBy }) => decidedBy === null)).toBe(true);
    expect(placements.slice(6).map(({ decidedBy }) => decidedBy?.groupNumber)).toEqual([2, 2]);
  });

  it('ranks every team once with byes', async () => {
    for (let count = 0; count <= 8; count++) {
      const order = seedOrder(await doubleElimination(5, count));
      expect([...order].sort()).toEqual([1, 2, 3, 4, 5]);
    }
  });

  it('puts the winner of the first grand final first while the reset is pending', async () => {
    // Turn 14 is the grand final, where seed 2 comes from the losers bracket.
    const input = await doubleElimination(8, 14, [14]);
    const placements = computeDetailedPlacements(input);
    expect(teamOrder(placements).slice(0, 3)).toEqual(['team-2', 'team-1', 'team-3']);
    expect(placements).toHaveLength(8);
    expect(placements.every(({ decidedBy }) => decidedBy !== null)).toBe(true);
  });
});

describe('two-team double elimination', () => {
  it('is one match whose winner is first', async () => {
    const input = await doubleElimination(2, 1, [1]);
    expect(input.matches).toHaveLength(1);
    expect(playedFormat('double_elimination', input.matches)).toBe('single_elimination');
    expect(isSingleEliminationDecided(input.groups, input.rounds, input.matches)).toBe(true);
    expect(computeEventPlacements(input).map(({ teamId, placement }) => [teamId, placement]))
      .toEqual([['team-2', 1], ['team-1', 2]]);
  });

  it('is undecided until the match is played', async () => {
    const input = await doubleElimination(2, 0);
    expect(isSingleEliminationDecided(input.groups, input.rounds, input.matches)).toBe(false);
  });

  it('does not apply to a larger stage', async () => {
    expect(playedFormat('double_elimination', (await doubleElimination(3, 0)).matches)).toBe('double_elimination');
  });
});

describe('placeDecidedMatchesDetailed', () => {
  it('records the match that decided each placement', () => {
    const placements = placeDecidedMatchesDetailed('event-1', 'single_elimination', [
      { id: 1, groupNumber: 1, roundNumber: 1, isLastRoundOfGroup: false, winnerTeamId: 'a', loserTeamId: 'c' },
      { id: 2, groupNumber: 1, roundNumber: 2, isLastRoundOfGroup: true, winnerTeamId: 'a', loserTeamId: 'b' },
    ]);
    expect(placements.map(({ teamId, won, decidedBy }) => [teamId, won, decidedBy?.id])).toEqual([
      ['a', true, 2], ['b', false, 2], ['c', false, 1],
    ]);
  });
});

describe('isSingleEliminationDecided', () => {
  const decided = (options: Parameters<typeof eightTeamBracket>[0]) => {
    const { groups, rounds, matches } = eightTeamBracket(options);
    return isSingleEliminationDecided(groups, rounds, matches);
  };

  it('needs the final', () => {
    expect(decided({})).toBe(true);
    expect(decided({ playFinal: false })).toBe(false);
  });

  it('needs a generated third-place match', () => {
    expect(decided({ thirdPlace: true })).toBe(true);
    expect(decided({ thirdPlace: true, playThird: false })).toBe(false);
  });

  it('does not wait for a third-place match that is a bye', () => {
    const { groups, rounds, matches } = eightTeamBracket({ thirdPlace: true, playThird: false });
    const withBye = matches.map((match) => (match.round_id === 21 ? { ...match, opponent2: null } : match));
    expect(isSingleEliminationDecided(groups, rounds, withBye)).toBe(true);
  });

  it('is never decided without a main bracket', () => {
    expect(isSingleEliminationDecided([], [], [])).toBe(false);
  });
});
