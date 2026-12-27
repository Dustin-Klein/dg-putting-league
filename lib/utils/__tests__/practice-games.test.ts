import type { PracticeSet } from '@/lib/types/practice';
import { ladderPoints, ladderSummary, pressureSummary } from '../practice-games';
import { gameProgress } from '../practice-rules';

function ladder(results: number[]) {
  const sets: PracticeSet[] = [];
  for (const makes of results) {
    const { next } = gameProgress({ mode: 'ladder', rulesVersion: 1, sets })!;
    sets.push({ ...next!, makes });
  }
  return sets;
}

/** One string per round, in throwing order (15, 25, 20 ft); "1" is a make. */
function pressure(...rounds: string[]) {
  return rounds.join('').split('').map((made, index) => (
    { distanceFt: [15, 25, 20][index % 3], attempts: 1, makes: Number(made) }
  ));
}

describe('Ladder', () => {
  it.each([
    ['one best set', [5, 4, 5, 3, 2, 2], '+15', 'Best set, from 20 ft'],
    ['two best sets from one distance', [5, 4, 4, 2, 3, 4], '+12', 'Best sets, from 20 ft'],
    ['best sets from two distances', [5, 4, 4, 3, 2, 3], '+12', 'Best sets, from 20 and 25 ft'],
    ['no makes', [0, 0, 0, 0, 0, 0], '+0', 'No makes this time'],
  ])('names %s', (_, results, value, label) => {
    expect(ladderSummary(ladder(results)).tiles[0]).toEqual({ value, label });
  });

  it.each([
    ['the top, summing every set there', [5, 5, 5, 5, 4, 3], '30 ft', 'Reached the top, 7/10'],
    ['a climb the last set continued, with only that set', [5, 5, 3, 3, 3, 4], '20 ft', 'Still climbing, 4/5'],
    ['a climb that starts on the last set', [3, 3, 3, 3, 3, 5], '10 ft', 'Still climbing, 5/5'],
    ['a game that never left 10 ft', [2, 1, 2, 1, 2, 1], '10 ft', 'Stayed here, 9/30'],
    ['a climb that stopped', [5, 4, 4, 2, 3, 4], '25 ft', 'Stopped the climb, 2/5'],
    ['a last set of three at the farthest distance', [5, 4, 3, 3, 3, 3], '20 ft', 'Stopped the climb, 12/20'],
  ])('describes %s', (_, results, value, label) => {
    const { farthestFt, tiles } = ladderSummary(ladder(results));
    expect(tiles[1]).toEqual({ value, label });
    expect(`${farthestFt} ft`).toBe(value);
  });

  it('describes a perfect game', () => {
    const sets = ladder([5, 5, 5, 5, 5, 5]);
    expect(sets.reduce((total, set) => total + ladderPoints(set), 0)).toBe(100);
    expect(ladderSummary(sets).tiles).toEqual([
      { value: '+25', label: 'Best sets, from 30 ft' },
      { value: '30 ft', label: 'Reached the top, 10/10' },
    ]);
  });

  it.each([[[5, 4, 4, 2, 3, 4]], [[0, 1, 2, 3, 4, 5]], [[5, 5, 5, 5, 5, 5]], [[4, 2, 4, 4, 1, 3]]])(
    'scores %j like the game rules', results => {
      const sets = ladder(results);
      expect(sets.reduce((total, set) => total + ladderPoints(set), 0))
        .toBe(gameProgress({ mode: 'ladder', rulesVersion: 1, sets })!.points);
    });
});

describe('Pressure 18', () => {
  it('groups putts by distance in throwing order and by round', () => {
    const { rows, rounds } = pressureSummary(pressure('101', '111', '100', '101', '011', '101'));
    expect(rows.map(({ distanceFt, makes }) => [distanceFt, makes])).toEqual([[15, 5], [25, 2], [20, 5]]);
    expect(rows[1].putts.map(putt => putt.makes)).toEqual([0, 1, 0, 0, 1, 0]);
    expect(rounds).toEqual([2, 3, 1, 2, 2, 2]);
  });

  it.each([
    ['one perfect round', ['101', '111', '100', '101', '011', '101'], 'Round 2', 'Perfect, 3 of 3'],
    ['one best round', ['100', '000', '101', '000', '000', '100'], 'Round 3', 'Best round, 2 of 3'],
    ['several perfect rounds', ['111', '000', '000', '000', '000', '111'], '2 rounds', 'Perfect, 3 of 3 each'],
    ['several best rounds', ['101', '011', '110', '100', '000', '000'], '3 rounds', 'Best, 2 of 3 each'],
    ['six perfect rounds', Array(6).fill('111'), 'All 6 rounds', 'Perfect, 3 of 3 each'],
    ['six equal rounds', Array(6).fill('100'), 'All 6 rounds', '1 of 3 each'],
    ['no makes', Array(6).fill('000'), 'All 6 rounds', '0 of 3 each'],
  ])('names %s', (_, rounds, value, label) => {
    expect(pressureSummary(pressure(...rounds)).tiles[0]).toEqual({ value, label });
  });

  it.each([
    ['one weak distance', ['111', '111', '101', '101', '101', '101'], '25 ft', 'Needs work, 2 of 6'],
    ['three makes as needing work', ['111', '111', '111', '101', '101', '101'], '25 ft', 'Needs work, 3 of 6'],
    ['four makes as the fewest', ['111', '111', '111', '111', '101', '101'], '25 ft', 'Fewest makes, 4 of 6'],
    ['two weak distances, nearest first', ['111', '111', '100', '100', '100', '100'], '20 and 25 ft', 'Needs work, 2 of 6 each'],
    ['two strong but lowest distances', ['111', '111', '111', '111', '111', '100'], '20 and 25 ft', 'Fewest makes, 5 of 6 each'],
    ['equal distances', ['111', '111', '111', '111', '000', '000'], 'Even', '4 of 6 from each distance'],
    ['a perfect game', Array(6).fill('111'), 'Perfect', '6 of 6 from each distance'],
    ['no makes', Array(6).fill('000'), 'Even', '0 of 6 from each distance'],
  ])('describes %s', (_, rounds, value, label) => {
    expect(pressureSummary(pressure(...rounds)).tiles[1]).toEqual({ value, label });
  });
});
