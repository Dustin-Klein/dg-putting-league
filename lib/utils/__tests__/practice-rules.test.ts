import { gameProgress } from '../practice-rules';

function ladder(...results: number[]) {
  return gameProgress({
    mode: 'ladder', rulesVersion: 1,
    sets: results.map(makes => ({ makes, distanceFt: 10, attempts: 5 })),
  });
}

it('moves up for four or five, stays for three, and drops for two or fewer', () => {
  expect(ladder(4, 3)).toEqual({ points: 10, totalSets: 6, next: { distanceFt: 15, attempts: 5 } });
  for (const makes of [0, 1, 2]) expect(ladder(5, makes)?.next?.distanceFt).toBe(10);
  for (const makes of [4, 5]) expect(ladder(4, makes)?.next?.distanceFt).toBe(20);
});

it('clamps Ladder stations at both ends and stops after six sets', () => {
  expect(ladder(0)?.next?.distanceFt).toBe(10);
  expect(ladder(5, 5, 5, 5, 5)?.next?.distanceFt).toBe(30);
  expect(ladder(0, 0, 0, 0, 0, 0)).toEqual({ points: 0, totalSets: 6, next: null });
  expect(ladder(5, 5, 5, 5, 5, 5)).toEqual({ points: 100, totalSets: 6, next: null });
});

it('does not silently apply version 1 to other versions or free practice', () => {
  expect(gameProgress({ mode: 'ladder', rulesVersion: 2, sets: [] })).toBeNull();
  expect(gameProgress({ mode: 'free', rulesVersion: 1, sets: [] })).toBeNull();
});
