import type { LaneBoardLane, LaneBoardMatch } from '@/lib/types/lane-board';
import { NAME_EM, scorecardRows, stacksNames, staggersNames, textWidth, type ScorecardRow } from './lane-scorecard';

/*
 * Sizes of the wide lane board, in `em` of the board's own font. The board is 114em wide. Without the
 * header, a 16:9 screen has 60em of height: 54.5em for the lanes and 5.4em for the on-deck line.
 */
const BOARD_EM = 114;
const LANES_EM = 54.5;
export const LANE_GAP_EM = 2.875;
export const FRAME_COLUMN_EM = 2.75;
const OPEN_LANE_EM = 13.75;
/** Wider, the two sides of a scorecard drift apart. */
const WIDEST_LANE_EM = 67.5;

/** With three lanes or fewer sharing the board, names and scores have room to be larger. */
const ROOMY_LANE_EM = 36;
const ROOMY_NAME_EM = 1.75;
const STAGGERED_NAME_EM = 1.85;
const ROOMY_STAGGERED_NAME_EM = 2.25;
/** Between staggered names, for the line that runs between them. */
export const STAGGERED_GAP_EM = 0.2;
const SCORE_EM = 2.375;
const ROOMY_SCORE_EM = 2.875;

const BASKET_EM = 12.25;
/** The tag band, the rule under the names and the space at the bottom. */
const CARD_TRIM_EM = 2.625 + 0.25 + 0.625;
/** The colored bar and the space above the totals. */
const BAR_EM = 0.375 + 1;
const TOTAL_EM = 8;
const SMALL_TOTAL_EM = 4.5;
const ROW_EM = 4;
export const NAME_LINE_HEIGHT = 1.3;
/** Over and under the names; then the rule under them, and the space under that. */
export const NAMES_PADDING_EM = 0.75;
const NAMES_RULE_EM = 0.125;
export const NAMES_MARGIN_EM = 0.25;
export const MAX_ROWS = 10;

export const SCORECARDS_PER_PAGE = 4;
export const STRIP_COLUMNS = 10;
/** One strip cell without its basket. */
const STRIP_TEXT_EM = 3.5;
const STRIP_BASKET_EM = 6.5;
const STRIP_MAX_EM = 20;
const STRIP_GAP_EM = 1;

export interface LaneBoardLayout {
  /** Lanes to draw as columns, in order: every lane, or with `strip` only the lanes with a match. */
  columns: LaneBoardLane[];
  /** Set when there are too many lanes for a column each. */
  strip: { basketEm: number } | null;
  /** Heights shared by every scorecard, so rows line up across lanes and pages. */
  rowEm: number;
  namesEm: number;
  /** Largest font sizes of a name and of a frame score. */
  nameEm: number;
  /** The largest name of a doubles lane, where partners get a line each, with the shared heights. */
  staggered: { nameEm: number; namesEm: number; rowEm: number };
  scoreEm: number;
  cardEm: number;
  totalEm: number;
}

/** How the wide board shows these lanes so all of it fits a 16:9 screen. */
export function laneBoardLayout(lanes: LaneBoardLane[]): LaneBoardLayout {
  const columns = lanes.length > SCORECARDS_PER_PAGE ? lanes.filter(({ match }) => match) : lanes;
  const roomy = Math.max(...columnWidths(lanesOnPage(columns, 0))) >= ROOMY_LANE_EM;
  const nameEm = roomy ? ROOMY_NAME_EM : NAME_EM;
  const matches = lanes.flatMap(({ match }) => match ?? []);
  const staggeredNameEm = roomy ? ROOMY_STAGGERED_NAME_EM : STAGGERED_NAME_EM;
  const rows = Math.max(1, ...matches.filter(({ status }) => status === 'playing').map((match) => visibleRows(match).length));

  let strip: LaneBoardLayout['strip'] = null;
  let top = BASKET_EM;
  let totalEm = TOTAL_EM;
  if (lanes.length > SCORECARDS_PER_PAGE) {
    const stripRows = Math.ceil(lanes.length / STRIP_COLUMNS);
    const basketEm = Math.max(1, Math.min(STRIP_BASKET_EM, STRIP_MAX_EM / stripRows - STRIP_TEXT_EM));
    strip = { basketEm };
    top = stripRows * (basketEm + STRIP_TEXT_EM) + STRIP_GAP_EM;
    if (stripRows > 1) totalEm = SMALL_TOTAL_EM;
  }
  const cardEm = LANES_EM - top - BAR_EM - totalEm;
  const nameRows = Math.max(2, ...matches.filter(({ sides }) => stacksNames(sides)).flatMap(({ sides }) =>
    sides.map(({ players }) => players.length)
  ));
  const staggeredEm = matches.some(({ sides }) => staggersNames(sides)) ? 2 * staggeredNameEm * NAME_LINE_HEIGHT + STAGGERED_GAP_EM : 0;
  const namesEm = Math.max(nameRows * nameEm * NAME_LINE_HEIGHT, staggeredEm) + 2 * NAMES_PADDING_EM + NAMES_RULE_EM;
  const rowEm = Math.min(ROW_EM, (cardEm - CARD_TRIM_EM - namesEm) / rows);
  return {
    columns,
    strip,
    rowEm,
    namesEm,
    nameEm,
    staggered: { nameEm: staggeredNameEm, namesEm, rowEm },
    scoreEm: roomy ? ROOMY_SCORE_EM : SCORE_EM,
    cardEm,
    totalEm,
  };
}

/** Column widths for lanes side by side: open lanes are narrow and the others share the rest. */
export function columnWidths(lanes: LaneBoardLane[]): number[] {
  const available = BOARD_EM - LANE_GAP_EM * (lanes.length - 1);
  const live = lanes.filter(({ match }) => match).length;
  if (live === 0) return lanes.map(() => Math.min(WIDEST_LANE_EM, available / lanes.length));
  const wide = Math.min(WIDEST_LANE_EM, (available - OPEN_LANE_EM * (lanes.length - live)) / live);
  return lanes.map(({ match }) => (match ? wide : OPEN_LANE_EM));
}

export const pageCount = (lanes: LaneBoardLane[]) => Math.max(1, Math.ceil(lanes.length / SCORECARDS_PER_PAGE));

/** Lanes on a page. The last page repeats lanes of the one before so every page is full. */
export function lanesOnPage(lanes: LaneBoardLane[], page: number): LaneBoardLane[] {
  const start = Math.max(0, Math.min(page * SCORECARDS_PER_PAGE, lanes.length - SCORECARDS_PER_PAGE));
  return lanes.slice(start, start + SCORECARDS_PER_PAGE);
}

/** The newest rows of a scorecard, reaching back further only to keep the highlighted row. */
export function visibleRows(match: LaneBoardMatch): ScorecardRow[] {
  const rows = scorecardRows(match);
  const current = rows.findIndex(({ state }) => state === 'current');
  const newest = Math.max(0, rows.length - MAX_ROWS);
  const start = current === -1 ? newest : Math.min(newest, current);
  return rows.slice(start, start + MAX_ROWS);
}

/** Leaves room for the Exit button in the corner of a TV board. */
export const ON_DECK_EM = 92;

/** Font size of the on-deck line, and whether its entries need a line each. */
export function fitOnDeck(entries: string[]): { stacked: boolean; size: number } {
  const widths = entries.map(textWidth);
  const oneLine = ON_DECK_EM / widths.reduce((sum, width) => sum + width + 3, 0);
  if (oneLine >= 1.25) return { stacked: false, size: Math.min(1.5, oneLine) };
  return { stacked: true, size: Math.max(1, Math.min(1.25, ON_DECK_EM / Math.max(...widths))) };
}
