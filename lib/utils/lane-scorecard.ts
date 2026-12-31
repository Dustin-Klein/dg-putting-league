import type { LaneBoardFrame, LaneBoardMatch, LaneBoardSide } from '@/lib/types/lane-board';

export interface ScorecardRow {
  number: number;
  /** "Frame 4", "Overtime", "Overtime 2" */
  name: string;
  /** The name cut down to fit between the two sides: "4", "OT", "OT2" */
  shortName: string;
  /** `current` is the highlighted row; at most one row has it. */
  state: 'scored' | 'current' | 'upcoming';
  /** Null until someone has a score in it. */
  frame: LaneBoardFrame | null;
}

/**
 * The frame rows of a match, top to bottom: every regulation frame, then the overtime frames.
 * Highlights the earliest started frame missing a player's score, else the next regulation frame,
 * else a new overtime frame if the totals are tied, else nothing.
 */
export function scorecardRows({ frames, regulation_frames, sides }: LaneBoardMatch): ScorecardRow[] {
  const byNumber = new Map(frames.map((frame) => [frame.number, frame]));
  const numbers = new Set(byNumber.keys());
  for (let number = 1; number <= regulation_frames; number++) numbers.add(number);

  const players = sides.flatMap((side) => side.players);
  const ordered = [...numbers].sort((a, b) => a - b);
  let current =
    ordered.find((number) => players.some(({ id }) => byNumber.has(number) && !byNumber.get(number)!.scores[id])) ??
    ordered.find((number) => !byNumber.has(number));
  if (current === undefined && (sides[0].score ?? 0) === (sides[1].score ?? 0)) {
    current = ordered[ordered.length - 1] + 1;
    ordered.push(current);
  }

  return ordered.map((number) => {
    const frame = byNumber.get(number) ?? null;
    const overtime = number - regulation_frames;
    const suffix = overtime > 1 ? overtime : '';
    return {
      number,
      name: overtime > 0 ? `Overtime ${suffix}`.trim() : `Frame ${number}`,
      shortName: overtime > 0 ? `OT${suffix}` : String(number),
      state: number === current ? 'current' : frame ? 'scored' : 'upcoming',
      frame,
    };
  });
}

/** First word, then the rest: "Mary Van Der Berg" is ["Mary", "Van Der Berg"]. */
export function splitName(name: string): string[] {
  const [first, ...rest] = name.trim().split(/\s+/);
  return rest.length > 0 ? [first, rest.join(' ')] : [first];
}

export function shortPlayerNames(names: string[]): string[] {
  return names.length > 1 ? names.map((name) => splitName(name).at(-1)!) : names;
}

/** "Pike & Dalton" for a team, "Drew Lang" for one player. */
export function shortTeamName(names: string[]): string {
  return shortPlayerNames(names).join(' & ');
}

export const NAME_EM = 1.375;
/** 12px on a 1280px wide page. */
const MIN_NAME_EM = 1.1875;
const NAME_PADDING_EM = 0.25;
/** The widest a word gets in Barlow Condensed, as a share of its width in Inter. */
const CONDENSED_WIDTH = 0.76;

/** Close to the width of `text` in semibold Inter, in units of its font size. */
export function textWidth(text: string): number {
  return [...text].reduce((width, char) => {
    if (/[ijl.'’ -]/i.test(char) && char !== 'J' && char !== 'L') return width + 0.28;
    if (/[frt]/.test(char)) return width + 0.4;
    if (/[mw]/i.test(char)) return width + 0.87;
    return width + (/[A-Z]/.test(char) ? 0.72 : 0.62);
  }, 0);
}

/** Three or more names side by side would be unreadable, so they are listed one per line. */
export const stacksNames = (sides: LaneBoardSide[]) => sides.some(({ players }) => players.length > 2);

/** The lines a player's name is set on. */
export const nameLines = (name: string, stacked: boolean) => (stacked ? [name.trim()] : splitName(name));

/**
 * How to set a lane's player names so the longest line fits its column: as designed, else in the
 * condensed face, shrunk down to a readable minimum. `largest` lets names grow in a wide lane. All names
 * of a lane match. Sizes are in `em`.
 */
export function fitNames(sides: LaneBoardSide[], sideWidth: number, largest = NAME_EM): { condensed: boolean; size: number } {
  const stacked = stacksNames(sides);
  const size = Math.min(
    ...sides.flatMap(({ players }) => {
      const available = (stacked ? sideWidth : sideWidth / players.length) - NAME_PADDING_EM;
      return players.flatMap(({ name }) => nameLines(name, stacked).map((line) => available / textWidth(line)));
    })
  );
  if (size >= NAME_EM) return { condensed: false, size: Math.min(size, largest) };
  return { condensed: true, size: Math.max(MIN_NAME_EM, Math.min(NAME_EM, size / CONDENSED_WIDTH)) };
}
