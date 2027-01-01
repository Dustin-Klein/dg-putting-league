import { partnerDivider, partnerPath } from '../lane-dividers';

const turns = { top: 0, between: 3, under: 6, bottom: 20 };
const path = (firstEnd: number, secondStart: number, under: number | null = turns.under) =>
  partnerPath(partnerDivider(6, firstEnd, secondStart), { ...turns, under });

describe('partnerDivider', () => {
  it('stays in the middle for names that do not reach it, or barely pass it', () => {
    expect(partnerDivider(6, 4, 9)).toEqual({ first: 6, second: 6, middle: 6 });
    expect(partnerDivider(6, 6.15, 5.85)).toEqual({ first: 6, second: 6, middle: 6 });
  });

  it('goes beside a name past the middle, far enough for two full corners', () => {
    expect(partnerDivider(6, 9, 2)).toEqual({ first: 9, second: 2, middle: 6 });
    const { first, second } = partnerDivider(6, 6.3, 5.7);
    expect(first).toBeCloseTo(6.8);
    expect(second).toBeCloseTo(5.2);
  });
});

describe('partnerPath', () => {
  it('is straight between two short names', () => {
    expect(path(4, 9)).toBe('M6 0L6 20');
  });

  it('bends around one long name', () => {
    expect(path(9, 9)).toBe('M9 0L9 2.6Q9 3 8.6 3L6.4 3Q6 3 6 3.4L6 20');
    expect(path(4, 2)).toBe('M6 0L6 2.6Q6 3 5.6 3L2.4 3Q2 3 2 3.4L2 5.6Q2 6 2.4 6L5.6 6Q6 6 6 6.4L6 20');
  });

  it('bends around two long names, back to the middle', () => {
    expect(path(9, 2)).toBe('M9 0L9 2.6Q9 3 8.6 3L2.4 3Q2 3 2 3.4L2 5.6Q2 6 2.4 6L5.6 6Q6 6 6 6.4L6 20');
  });

  it('ends beside the second name when there are no scores under it', () => {
    expect(path(9, 2, null)).toBe('M9 0L9 2.6Q9 3 8.6 3L2.4 3Q2 3 2 3.4L2 20');
  });
});
