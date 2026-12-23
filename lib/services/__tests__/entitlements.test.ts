import { decideCoverage, describePlan, isPlanNeeded, paidCoverage } from '@/lib/utils/coverage';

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
  expect(decideCoverage({ comp: { through }, paid: null, used }, date, now).kind).toBe(kind);
});

it.each([
  [null, 0, { kind: 'free', paidState: null, coveredThrough: null, endsSoon: false, freeNightsLeft: 2 }],
  [null, 1, { kind: 'free', paidState: null, coveredThrough: null, endsSoon: false, freeNightsLeft: 1 }],
  [null, 3, { kind: 'none', paidState: null, coveredThrough: null, endsSoon: false, freeNightsLeft: 0 }],
  [{ through: null }, 2, { kind: 'complimentary', paidState: null, coveredThrough: null, endsSoon: false, freeNightsLeft: 0 }],
  [{ through: '2027-01-16' }, 2, { kind: 'complimentary', paidState: null, coveredThrough: '2027-01-16', endsSoon: false, freeNightsLeft: 0 }],
  [{ through: '2027-01-15' }, 1, { kind: 'complimentary', paidState: null, coveredThrough: '2027-01-15', endsSoon: true, freeNightsLeft: 1 }],
  [{ through: '2027-01-01' }, 2, { kind: 'complimentary', paidState: null, coveredThrough: '2027-01-01', endsSoon: true, freeNightsLeft: 0 }],
  [{ through: '2026-12-31' }, 1, { kind: 'free', paidState: null, coveredThrough: null, endsSoon: false, freeNightsLeft: 1 }],
  [{ through: '2026-12-31' }, 2, { kind: 'none', paidState: null, coveredThrough: null, endsSoon: false, freeNightsLeft: 0 }],
])('describes coverage %j with %i used', (comp, used, plan) => {
  expect(describePlan({ comp, paid: null, used }, '2027-01-01')).toEqual(plan);
});

it('still covers the last date for an organizer whose local date is a day behind UTC', () => {
  const state = { comp: { through: '2026-12-31' }, paid: null, used: 2 };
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
  expect(isPlanNeeded({ comp, paid: null, used }, now)).toBe(blocked);
  const refusal = decideCoverage({ comp, paid: null, used }, '2027-06-01', now);
  if (refusal.kind === 'denied') {
    expect(refusal).toMatchObject(blocked
      ? { reason: 'plan_needed', latestDate: null }
      : { reason: 'date_out_of_range', latestDate: comp?.through });
  }
});

const row = (status: string, paid_through: string | null, cancels = false) => ({ status, paid_through, cancels });

it.each([
  ['active', false, 'renewing', '2027-02-01'],
  ['active', true, 'ending', '2027-01-01'],
  ['past_due', false, 'overdue', '2027-01-08'],
  ['past_due', true, 'overdue', '2027-01-08'],
  ['canceled', false, 'ending', '2027-01-01'],
  ['mismatch', false, 'ending', '2027-01-01'],
])('resolves %s (cancels %s) as %s through %s until 7 days past the paid period have ended everywhere', (status, cancels, state, through) => {
  const rows = [row(status, '2027-01-01', cancels)];
  expect(paidCoverage(rows, new Date('2027-01-09T23:59:59Z'))).toEqual({ state, through });
  expect(paidCoverage(rows, new Date('2027-01-10T00:00:00Z'))).toEqual({ state: 'ending', through: '2027-01-01' });
});

it('covers an overdue owner behind UTC through the last covered evening', () => {
  const evening = new Date('2027-01-09T03:00:00Z');
  const state = { comp: null, paid: paidCoverage([row('past_due', '2027-01-01')], evening), used: 2 };
  expect(decideCoverage(state, '2027-01-08', evening).kind).toBe('paid');
  expect(isPlanNeeded(state, evening)).toBe(false);
  expect(describePlan(state, '2027-01-08')).toMatchObject({ paidState: 'overdue', coveredThrough: '2027-01-08' });
  expect(describePlan(state, '2027-01-09').kind).toBe('none');
});

it.each([
  ['nothing', [], null],
  ['an unpaid Checkout', [row('pending', null)], null],
  ['an active row with nothing paid', [row('active', null)], null],
  ['a mismatch never paid', [row('mismatch', null)], null],
  ['a new row beside an old one', [row('active', '2027-01-20'), row('canceled', '2026-12-25')], { state: 'renewing', through: '2027-02-20' }],
  ['a new unpaid row beside an old one', [row('pending', null), row('canceled', '2027-01-20')], { state: 'ending', through: '2027-01-20' }],
  ['a tie, renewing first', [row('active', '2027-01-01'), row('canceled', '2027-02-01')], { state: 'renewing', through: '2027-02-01' }],
  ['a tie, renewing last', [row('canceled', '2027-02-01'), row('active', '2027-01-01')], { state: 'renewing', through: '2027-02-01' }],
])('resolves %s', (_, rows, paid) => {
  expect(paidCoverage(rows, now)).toEqual(paid);
});

it.each([
  ['the last covered date', null, '2027-01-10', '2027-01-10', { kind: 'paid' }],
  ['a date past it', null, '2027-01-10', '2027-01-11', { kind: 'denied', reason: 'date_out_of_range', latestDate: '2027-01-10' }],
  ['paid time that ended yesterday in UTC', null, '2026-12-31', '2026-12-31', { kind: 'paid' }],
  ['a back-dated night after paid time ended', null, '2026-12-30', '2026-12-01', { kind: 'denied', reason: 'plan_needed', latestDate: null }],
  ['complimentary before paid', '2027-01-05', '2027-01-10', '2027-01-05', { kind: 'complimentary' }],
  ['paid past complimentary', '2027-01-05', '2027-01-10', '2027-01-06', { kind: 'paid' }],
  ['the later paid date', '2027-01-05', '2027-01-10', '2027-02-01', { kind: 'denied', reason: 'date_out_of_range', latestDate: '2027-01-10' }],
  ['the later complimentary date', '2027-01-15', '2027-01-10', '2027-02-01', { kind: 'denied', reason: 'date_out_of_range', latestDate: '2027-01-15' }],
  ['no ended complimentary date', '2026-12-01', '2027-01-10', '2027-02-01', { kind: 'denied', reason: 'date_out_of_range', latestDate: '2027-01-10' }],
])('decides %s', (_, comp, through, date, decision) => {
  const state = { comp: comp ? { through: comp } : null, paid: { through, state: 'ending' as const }, used: 2 };
  expect(decideCoverage(state, date, now)).toEqual(decision);
});

it('uses a free night past the paid time', () => {
  const state = { comp: null, paid: { through: '2027-01-10', state: 'renewing' as const }, used: 1 };
  expect(decideCoverage(state, '2027-01-11', now).kind).toBe('free');
});

it.each([
  [null, 'renewing', 'paid', '2027-01-10'],
  ['2027-01-20', 'renewing', 'paid', '2027-01-20'],
  ['2027-01-20', 'overdue', 'complimentary', '2027-01-20'],
  ['2027-01-10', 'ending', 'complimentary', '2027-01-10'],
  ['2027-01-09', 'ending', 'paid', '2027-01-10'],
  ['2026-12-31', 'overdue', 'paid', '2027-01-10'],
] as const)('with complimentary through %s, describes %s as %s through %s', (comp, state, kind, coveredThrough) => {
  expect(describePlan({ comp: comp ? { through: comp } : null, paid: { through: '2027-01-10', state }, used: 2 }, '2027-01-01'))
    .toMatchObject({ kind, coveredThrough, paidState: kind === 'paid' ? state : null });
});
