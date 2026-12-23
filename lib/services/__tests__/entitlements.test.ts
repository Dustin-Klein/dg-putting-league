import { decideCoverage, describePlan, isPlanNeeded } from '@/lib/utils/coverage';

const now = new Date('2027-01-01T03:00:00Z');

it.each([
  [null, '2030-01-01', 0, 'complimentary'],
  [null, '2030-01-01', 100, 'complimentary'],
  ['2026-12-31', '2026-12-31', 2, 'complimentary'],
  ['2026-12-30', '2026-12-30', 1, 'free'],
  ['2026-12-30', '2026-12-30', 2, 'denied'],
  ['2027-01-01', '2027-01-02', 0, 'free'],
  ['2027-01-01', '2027-01-02', 3, 'denied'],
] as const)('through %s, event %s, %i used gives %s', (through, date, used, kind) => {
  expect(decideCoverage({ comp: { through }, used }, date, now).kind).toBe(kind);
});

it.each([
  [null, 0, { kind: 'free', coveredThrough: null, endsSoon: false, freeNightsLeft: 2 }],
  [null, 1, { kind: 'free', coveredThrough: null, endsSoon: false, freeNightsLeft: 1 }],
  [null, 3, { kind: 'none', coveredThrough: null, endsSoon: false, freeNightsLeft: 0 }],
  [{ through: null }, 2, { kind: 'complimentary', coveredThrough: null, endsSoon: false, freeNightsLeft: 0 }],
  [{ through: '2027-01-16' }, 2, { kind: 'complimentary', coveredThrough: '2027-01-16', endsSoon: false, freeNightsLeft: 0 }],
  [{ through: '2027-01-15' }, 1, { kind: 'complimentary', coveredThrough: '2027-01-15', endsSoon: true, freeNightsLeft: 1 }],
  [{ through: '2027-01-01' }, 2, { kind: 'complimentary', coveredThrough: '2027-01-01', endsSoon: true, freeNightsLeft: 0 }],
  [{ through: '2026-12-31' }, 1, { kind: 'free', coveredThrough: null, endsSoon: false, freeNightsLeft: 1 }],
  [{ through: '2026-12-31' }, 2, { kind: 'none', coveredThrough: null, endsSoon: false, freeNightsLeft: 0 }],
])('describes coverage %j with %i used', (comp, used, plan) => {
  expect(describePlan({ comp, used }, '2027-01-01')).toEqual(plan);
});

it('still covers the last date for an organizer whose local date is a day behind UTC', () => {
  const state = { comp: { through: '2026-12-31' }, used: 2 };
  expect(describePlan(state, '2026-12-31').kind).toBe('complimentary');
  expect(decideCoverage(state, '2026-12-31', now).kind).toBe('complimentary');
  expect(describePlan(state, '2027-01-01').kind).toBe('none');
  expect(decideCoverage(state, '2027-01-01', now).kind).toBe('denied');
});

it.each([
  [null, 1, false],
  [null, 2, true],
  [{ through: null }, 2, false],
  [{ through: '2026-12-31' }, 2, false],
  [{ through: '2026-12-30' }, 2, true],
  [{ through: '2026-12-30' }, 1, false],
])('blocks new nights for %j with %i used: %s', (comp, used, blocked) => {
  expect(isPlanNeeded({ comp, used }, now)).toBe(blocked);
  const refusal = decideCoverage({ comp, used }, '2027-06-01', now);
  if (refusal.kind === 'denied') {
    expect(refusal).toMatchObject(blocked
      ? { reason: 'plan_needed', latestDate: null }
      : { reason: 'date_out_of_range', latestDate: comp?.through });
  }
});
