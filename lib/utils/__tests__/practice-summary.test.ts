import { summarizeSets } from '../practice-summary';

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
