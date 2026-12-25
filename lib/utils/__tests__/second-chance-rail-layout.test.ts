import { getSecondChanceRailLayout } from '../second-chance-rail-layout';

const people = (count: number, prefix = 'Player') =>
  Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`);

describe('getSecondChanceRailLayout', () => {
  it.each([
    // pending, signed up, wide, pending pages, signed-up pages
    [0, 0, false, 1, 1],
    [0, 14, false, 1, 3],
    [10, 6, false, 1, 1],
    [10, 7, false, 1, 2],
    [11, 9, true, 1, 1],
    [11, 10, true, 1, 2],
    [20, 8, true, 1, 1],
    [20, 40, true, 1, 5],
    [21, 0, true, 2, 1],
    [21, 30, true, 2, 4],
    [62, 2, true, 4, 1],
    [62, 50, true, 4, 6],
  ])('fits %i pending and %i signed up', (pendingCount, signedCount, wide, pendingPages, signedPages) => {
    const pending = people(pendingCount);
    const signedUp = people(signedCount, 'Signed');
    const cycle = Array.from({ length: Math.max(pendingPages, signedPages) }, (_, tick) =>
      getSecondChanceRailLayout(pending, signedUp, tick));

    for (const layout of cycle) {
      expect(layout.wide).toBe(wide);
      expect(layout.pending).toMatchObject({ columns: wide ? 2 : 1, pageCount: pendingPages });
      expect(layout.signedUp).toMatchObject({ columns: wide ? 3 : 2, pageCount: signedPages });
      expect(layout.pending.names.length).toBeLessThanOrEqual(wide ? 20 : 10);
      expect(layout.signedUp.names.length).toBeLessThanOrEqual(wide ? 9 : 6);
    }
    expect(cycle.slice(0, pendingPages).flatMap(layout => layout.pending.names)).toEqual(pending);
    expect(cycle.slice(0, signedPages).flatMap(layout => layout.signedUp.names)).toEqual(signedUp);
  });

  it('turns both lists on one tick, each wrapping at its own page count', () => {
    const pages = [0, 1, 2, 3, 4].map(tick => {
      const { pending, signedUp } = getSecondChanceRailLayout(people(62), people(10), tick);
      return [pending.page, signedUp.page];
    });
    expect(pages).toEqual([[1, 1], [2, 2], [3, 1], [4, 2], [1, 1]]);
  });

  it('never shows an empty page when a list shrinks mid-cycle', () => {
    for (let tick = 0; tick < 12; tick++) {
      for (let count = 62; count > 0; count--) {
        const { pending, signedUp } = getSecondChanceRailLayout(people(count), people(count), tick);
        expect(pending.names).not.toHaveLength(0);
        expect(signedUp.names).not.toHaveLength(0);
        expect(pending.page).toBeLessThanOrEqual(pending.pageCount);
        expect(signedUp.page).toBeLessThanOrEqual(signedUp.pageCount);
      }
    }
  });
});
