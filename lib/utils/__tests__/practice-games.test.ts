import type { PracticeSet } from '@/lib/types/practice';
import { ladderPoints, ladderSummary } from '../practice-games';
import { gameProgress } from '../practice-rules';

function ladder(results: number[]) {
  const sets: PracticeSet[] = [];
  for (const makes of results) {
    const { next } = gameProgress({ mode: 'ladder', rulesVersion: 1, sets })!;
    sets.push({ ...next!, makes });
  }
  return sets;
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
