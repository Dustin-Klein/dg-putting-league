export interface RailList<T = string> {
  /** Entries on the current page, in the order given. */
  names: T[];
  columns: number;
  /** 1-based, for "1 of 3". */
  page: number;
  /** At least 1, even for an empty list. */
  pageCount: number;
}

export interface SecondChanceRailLayout<P = string> {
  wide: boolean;
  pending: RailList<P>;
  signedUp: RailList;
}

/** Rows on a full page of the pending list, narrow or wide. */
export const PENDING_ROWS = 10;
/** The signed-up list keeps room for this many rows, however long the pending list is. */
export const MIN_SIGNED_UP_ROWS = 3;

const NARROW = { pendingColumns: 1, signedUpColumns: 2 };
const WIDE = { pendingColumns: 2, signedUpColumns: 3 };

function pageSize(columns: number, rows: number) {
  return { columns, perPage: columns * rows };
}

function pageOf<T>(names: T[], { columns, perPage }: { columns: number; perPage: number }, tick: number): RailList<T> {
  const pageCount = Math.max(1, Math.ceil(names.length / perPage));
  const index = tick % pageCount;
  return {
    names: names.slice(index * perPage, (index + 1) * perPage),
    columns,
    page: index + 1,
    pageCount,
  };
}

/** Only the pending list decides the width. */
export function isWideRail(pendingCount: number) {
  return pendingCount > PENDING_ROWS;
}

/**
 * `signedUpRows` is how many rows of signed-up names fit on the screen. `tick` is a non-negative counter shared by both lists;
 * it wraps per list, so it stays valid when a list or `signedUpRows` changes.
 */
export function getSecondChanceRailLayout<P>(
  pending: P[],
  signedUp: string[],
  tick: number,
  signedUpRows: number,
): SecondChanceRailLayout<P> {
  const wide = isWideRail(pending.length);
  const size = wide ? WIDE : NARROW;
  return {
    wide,
    pending: pageOf(pending, pageSize(size.pendingColumns, PENDING_ROWS), tick),
    signedUp: pageOf(signedUp, pageSize(size.signedUpColumns, signedUpRows), tick),
  };
}
