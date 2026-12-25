export interface RailList {
  /** Names on the current page, in the order given. */
  names: string[];
  columns: number;
  /** 1-based, for "1 of 3". */
  page: number;
  /** At least 1, even for an empty list. */
  pageCount: number;
}

export interface SecondChanceRailLayout {
  wide: boolean;
  pending: RailList;
  signedUp: RailList;
}

const NARROW = { pending: { columns: 1, perPage: 10 }, signedUp: { columns: 2, perPage: 6 } };
const WIDE = { pending: { columns: 2, perPage: 20 }, signedUp: { columns: 3, perPage: 9 } };

function pageOf(names: string[], { columns, perPage }: { columns: number; perPage: number }, tick: number): RailList {
  const pageCount = Math.max(1, Math.ceil(names.length / perPage));
  const index = tick % pageCount;
  return {
    names: names.slice(index * perPage, (index + 1) * perPage),
    columns,
    page: index + 1,
    pageCount,
  };
}

/**
 * Only the pending list decides the width. `tick` is a non-negative counter shared by both lists;
 * it wraps per list, so it stays valid when a list shrinks.
 */
export function getSecondChanceRailLayout(
  pending: string[],
  signedUp: string[],
  tick: number,
): SecondChanceRailLayout {
  const wide = pending.length > NARROW.pending.perPage;
  const size = wide ? WIDE : NARROW;
  return {
    wide,
    pending: pageOf(pending, size.pending, tick),
    signedUp: pageOf(signedUp, size.signedUp, tick),
  };
}
