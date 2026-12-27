import { compareWithUsual, summarizeSets } from '../practice-summary';

it('sums repeated distances and orders them nearest first', () => {
  const sets = [
    { distanceFt: 25, makes: 2, attempts: 5 },
    { distanceFt: 5, makes: 3, attempts: 3 },
    { distanceFt: 15, makes: 4, attempts: 5 },
    { distanceFt: 25, makes: 1, attempts: 10 },
  ];
  const original = structuredClone(sets);
  expect(summarizeSets(sets)).toEqual({
    makes: 10,
    attempts: 23,
    distances: [
      { distanceFt: 5, makes: 3, attempts: 3 },
      { distanceFt: 15, makes: 4, attempts: 5 },
      { distanceFt: 25, makes: 3, attempts: 15 },
    ],
  });
  expect(sets).toEqual(original);
});

it('keeps a single set without makes', () => {
  const set = { distanceFt: 30, makes: 0, attempts: 5 };
  expect(summarizeSets([set])).toEqual({ makes: 0, attempts: 5, distances: [set] });
});

const at = (distanceFt: number, makes: number, attempts: number) => ({ distanceFt, makes, attempts });
const compare = (sets: ReturnType<typeof at>[], ...distances: ReturnType<typeof at>[]) => compareWithUsual(sets, { distances });

it('weights usual rates by this session’s attempts', () => {
  const { overall, distances } = compare([at(15, 18, 20), at(20, 4, 10)], at(15, 50, 100), at(20, 2, 10));
  expect(overall).toMatchObject({ verdict: 'better', attempts: 30, distances: [15, 20] });
  expect(overall!.rate).toBeCloseTo(73.333);
  expect(overall!.usual).toBeCloseTo(40);
  expect(overall!.change).toBeCloseTo(33.333);
  expect(distances.map(row => row.change)).toEqual([40, 20]);
});

it.each([
  ['3 points up', 53, 100, 50, 100, 'better'],
  ['3 points down', 47, 100, 50, 100, 'below'],
  ['just under 3 points up', 53, 100, 501, 1000, 'about'],
  ['just under 3 points down', 47, 100, 499, 1000, 'about'],
  ['no change', 50, 100, 50, 100, 'about'],
  ['one putt of three up', 2, 3, 4, 12, 'better'],
  ['one putt of three down', 1, 3, 8, 12, 'below'],
  ['under one putt of five', 4, 5, 61, 100, 'about'],
])('gives a verdict for %s', (_, makes, attempts, usualMakes, usualAttempts, verdict) => {
  expect(compare([at(15, makes, attempts)], at(15, usualMakes, usualAttempts)).overall?.verdict).toBe(verdict);
});

it('needs 10 earlier attempts for a usual rate', () => {
  expect(compare([at(15, 5, 5)], at(15, 0, 9))).toMatchObject({ overall: null, distances: [{ usual: null, change: null }] });
  expect(compare([at(15, 5, 5)], at(15, 0, 10))).toMatchObject({ overall: { usual: 0 }, distances: [{ usual: 0, change: 100 }] });
});

it('compares only distances with history, if they cover at least half the putts', () => {
  const half = compare([at(15, 5, 5), at(20, 0, 5)], at(15, 5, 10));
  expect(half).toMatchObject({ makes: 5, attempts: 10, overall: { rate: 100, usual: 50, attempts: 5, distances: [15] } });
  const under = compare([at(15, 5, 5), at(20, 0, 6)], at(15, 5, 10));
  expect(under).toMatchObject({ overall: null, distances: [{ change: 50 }, { change: null }] });
});
