import type { LaneBoardLane, LaneBoardMatch } from '@/lib/types/lane-board';
import { columnWidths, fitOnDeck, laneBoardLayout, lanesOnPage, pageCount, visibleRows } from '../lane-board-layout';

const match = ({ size = 2, regulation = 5, done = 3, status = 'playing', missing }: {
  size?: number; regulation?: number; done?: number; status?: LaneBoardMatch['status']; missing?: number;
} = {}): LaneBoardMatch => ({
  id: 1, event: 'main', status, round_name: '', regulation_frames: regulation,
  sides: [{ score: 2, players: players('a', size) }, { score: 1, players: players('b', size) }],
  frames: Array.from({ length: done }, (_, index) => ({
    number: index + 1, overtime: index >= regulation,
    scores: Object.fromEntries(
      [...players('a', size), ...players('b', missing === index + 1 ? 0 : size)].map(({ id }) => [id, { points: 1, perfect: false }])
    ),
  })),
});
const players = (side: string, size: number) => Array.from({ length: size }, (_, index) => ({ id: `${side}${index}`, player_id: `${side}${index}`, name: 'Bo Li' }));
const lanes = (...matches: (LaneBoardMatch | null)[]): LaneBoardLane[] =>
  matches.map((m, index) => ({ id: `${index + 1}`, label: `Lane ${index + 1}`, maintenance: false, lent: null, match: m }));
const many = (count: number, m: LaneBoardMatch | null = match()) => lanes(...Array<LaneBoardMatch | null>(count).fill(m));
const ids = (list: LaneBoardLane[]) => list.map(({ id }) => id).join();

describe('laneBoardLayout', () => {
  it('gives up to four lanes a column each, as designed', () => {
    const layout = laneBoardLayout(lanes(match(), null, match(), match()));
    expect(ids(layout.columns)).toBe('1,2,3,4');
    expect(layout).toMatchObject({ strip: null, rowEm: 4, totalEm: 8 });
    expect(laneBoardLayout(many(4))).toMatchObject({ rowEm: 4, nameEm: 1.375, staggered: { nameEm: 1.85 }, scoreEm: 2.375 });
  });

  it('moves the baskets of more lanes into a strip over the lanes with a match', () => {
    const layout = laneBoardLayout(lanes(match(), null, match({ status: 'called' }), null, match()));
    expect(layout.strip).not.toBeNull();
    expect(ids(layout.columns)).toBe('1,3,5');
    expect(laneBoardLayout(many(5, null)).columns).toEqual([]);
  });

  it('shares one row height, set by the lane with the most rows', () => {
    const { rowEm } = laneBoardLayout(lanes(match(), match({ regulation: 10 })));
    expect(rowEm).toBeLessThan(4);
    expect(laneBoardLayout(lanes(match({ regulation: 10, done: 13 }), match())).rowEm).toBe(rowEm);
    expect(laneBoardLayout(lanes(match({ regulation: 10, status: 'called' }), match())).rowEm).toBe(4);
  });

  it('makes room for the names of every kind of lane', () => {
    const height = (...matches: (LaneBoardMatch | null)[]) => laneBoardLayout(lanes(...matches)).namesEm;
    const singles = match({ size: 1 });
    expect(height(singles, singles, singles, singles)).toBeCloseTo(2 * 1.375 * 1.3 + 1.625);
    expect(height(singles, match(), singles, singles)).toBeCloseTo(2 * 1.85 * 1.3 + 0.2 + 1.625);
    expect(height(match(), match())).toBeCloseTo(2 * 2.25 * 1.3 + 0.2 + 1.625);
    expect(height(match({ size: 4 }), match(), singles, singles)).toBeCloseTo(4 * 1.375 * 1.3 + 1.625);
  });

  it('keeps five frames of doubles at the full row height', () => {
    const { rowEm, staggered, namesEm } = laneBoardLayout(many(4));
    expect(rowEm).toBe(4);
    expect(staggered).toEqual({ nameEm: 1.85, namesEm, rowEm });
  });

  it.each([1, 3, 4, 5, 8, 10, 11, 20, 34].flatMap((count) => [[count, 4], [count, 2]]))('fits %i lanes of the longest scorecards for teams of %i in the height of a TV', (count, size) => {
    const { strip, cardEm, namesEm, rowEm, totalEm } = laneBoardLayout(many(count, match({ size, regulation: 10, done: 13 })));
    const top = strip ? Math.ceil(count / 10) * (strip.basketEm + 3.5) + 1 : 12.25;
    expect(top + cardEm + 0.375 + 1 + totalEm).toBeLessThanOrEqual(54.5 + 1e-9);
    expect(2.625 + namesEm + 0.25 + rowEm * 10 + 0.625).toBeLessThanOrEqual(cardEm + 1e-9);
    if (count <= 20) expect(rowEm).toBeGreaterThan(1.4);
  });
});

describe('columnWidths', () => {
  const total = (widths: number[]) => widths.reduce((sum, width) => sum + width, 2.875 * (widths.length - 1));

  it('keeps open lanes narrow and shares the rest between lanes with a match', () => {
    const [open, wide, called, other] = columnWidths(lanes(null, match(), match({ status: 'called' }), null));
    expect(open).toBe(other);
    expect(wide).toBe(called);
    expect(wide).toBeGreaterThan(open * 2.5);
    expect(total([open, wide, called, other])).toBeCloseTo(114);
  });

  it('shares the board evenly when every lane is alike', () => {
    expect(new Set(columnWidths(many(4))).size).toBe(1);
    expect(total(columnWidths(many(4)))).toBeCloseTo(114);
    expect(total(columnWidths(many(4, null)))).toBeCloseTo(114);
  });

  it('does not stretch a lone lane across the board', () => {
    expect(columnWidths(many(1))[0]).toBeLessThan(70);
  });
});

describe('pages', () => {
  it('fills the last page with lanes of the one before', () => {
    const nine = many(9);
    expect(pageCount(nine)).toBe(3);
    expect([0, 1, 2].map((page) => ids(lanesOnPage(nine, page)))).toEqual(['1,2,3,4', '5,6,7,8', '6,7,8,9']);
  });

  it('has one page for four lanes or fewer', () => {
    expect([0, 1, 4, 5].map((count) => pageCount(many(count)))).toEqual([1, 1, 1, 2]);
    expect(ids(lanesOnPage(many(2), 0))).toBe('1,2');
  });
});

describe('visibleRows', () => {
  const rows = (m: LaneBoardMatch) => visibleRows(m).map(({ shortName }) => shortName).join();

  it('keeps ten rows and drops the oldest past that', () => {
    expect(rows(match({ regulation: 10 }))).toBe('1,2,3,4,5,6,7,8,9,10');
    expect(rows(match({ regulation: 10, done: 13 }))).toBe('4,5,6,7,8,9,10,OT,OT2,OT3');
  });

  it('never drops the highlighted row', () => {
    expect(rows(match({ regulation: 10, done: 13, missing: 2 }))).toBe('2,3,4,5,6,7,8,9,10,OT');
  });
});

describe('fitOnDeck', () => {
  const entry = (length: number) => 'n'.repeat(length);

  it('keeps short entries on one line at the designed size, then shrinks them a little', () => {
    expect(fitOnDeck([entry(40), entry(40)])).toEqual({ stacked: false, size: 1.5 });
    const { stacked, size } = fitOnDeck([entry(50), entry(50)]);
    expect(stacked).toBe(false);
    expect(size).toBeLessThan(1.5);
  });

  it('gives longer entries a line each, down to a minimum size', () => {
    expect(fitOnDeck([entry(80), entry(80)])).toEqual({ stacked: true, size: 1.25 });
    expect(fitOnDeck([entry(300), entry(20)])).toEqual({ stacked: true, size: 1 });
  });
});
