import type { LaneBoardFrame, LaneBoardMatch, LaneBoardPlayer, LaneBoardSide } from '@/lib/types/lane-board';
import { partnerDivider, type PartnerDivider } from './lane-dividers';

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

/** "C. Baker" for Chris Baker. */
function initialName(name: string): string {
  const [first, rest] = splitName(name);
  return rest ? `${[...first][0].toUpperCase()}. ${rest}` : first;
}

/** Each player's short name by `player_id`. Different players who would share one get their full names. */
export function rosterShortNames(roster: { player_id: string; name: string }[]): Map<string, string> {
  const nameById = new Map(roster.map(({ player_id, name }) => [player_id, name]));
  const key = (name: string) => initialName(name).toLowerCase();
  const uses = new Map<string, number>();
  for (const name of nameById.values()) uses.set(key(name), (uses.get(key(name)) ?? 0) + 1);
  return new Map([...nameById].map(([id, name]) => [id, uses.get(key(name)) === 1 ? initialName(name) : name]));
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

/** Doubles on the wide board: partners get a line each, which both can use the full width of. */
export const staggersNames = (sides: LaneBoardSide[]) =>
  !stacksNames(sides) && sides.some(({ players }) => players.length === 2);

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

/** At least the width of `text` in semibold Barlow Condensed, in units of its font size. */
function condensedWidth(text: string): number {
  return [...text].reduce((width, char) => {
    // Not in the font, so drawn in a wider fallback.
    if (/[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{Zs}]|[\u2E80-\uFFEF]/u.test(char)) return width + 1.05;
    if (/[ijlI.'’ ]/.test(char)) return width + 0.22;
    if (/[frt-]/.test(char)) return width + 0.31;
    if (/[mwW]/.test(char)) return width + 0.67;
    if (/[MN]/.test(char)) return width + 0.54;
    return width + (char === char.toLowerCase() ? 0.44 : 0.48);
  }, 0);
}

/** Space at the edges of a side, and the least of it when a name is long. */
const STAGGERED_INSET_EM = 0.4;
const MIN_STAGGERED_INSET_EM = 0.2;
/** Between a name and the line around it. */
const DIVIDER_GAP_EM = 0.4;
/** The `You` tag beside a name, with the space between them. */
const YOU_TAG_EM = 2.9;

export interface StaggeredNames {
  size: number;
  inset: number;
  /** False when a long name leaves no room for the `You` tag beside it. */
  tagged: boolean;
  /** The line between the partners of each side; null for a side that is not a pair. */
  dividers: (PartnerDivider | null)[];
}

/**
 * `fitNames` for staggered names: short, condensed and on one line each, with room for the line that goes
 * around them. `myPlayerId` gets room for a `You` tag too.
 */
export function fitStaggeredNames(sides: LaneBoardSide[], sideWidth: number, largest: number, myPlayerId?: string): StaggeredNames {
  const width = ({ name, short_name }: LaneBoardPlayer) => condensedWidth(short_name ?? name);
  const tag = (player: LaneBoardPlayer) => (myPlayerId && player.player_id === myPlayerId ? YOU_TAG_EM : 0);
  const fit = (inset: number, tagged: boolean) => {
    const sizes = sides.flatMap(({ players }) => {
      if (players.length !== 2) return players.flatMap(({ name }) => splitName(name).map((line) => (sideWidth - NAME_PADDING_EM) / condensedWidth(line)));
      return players.map((player) => (sideWidth - 2 * inset - DIVIDER_GAP_EM - (tagged ? tag(player) : 0)) / width(player));
    });
    return { size: Math.max(MIN_NAME_EM, Math.min(largest, ...sizes)), inset, tagged };
  };
  const best = [fit(STAGGERED_INSET_EM, true), fit(MIN_STAGGERED_INSET_EM, true)].find(({ size }) => size >= NAME_EM)
    ?? fit(MIN_STAGGERED_INSET_EM, false);

  const { size, inset, tagged } = best;
  // From a name's own edge of the side: centered over the scores, or from the inset when it is wider.
  const reach = (player: LaneBoardPlayer) => {
    const name = size * width(player);
    const end = Math.max(inset + name, sideWidth / 4 + name / 2) + (tagged ? tag(player) : 0) + DIVIDER_GAP_EM;
    return Math.min(end, sideWidth - inset);
  };
  return {
    ...best,
    dividers: sides.map(({ players }) =>
      players.length === 2 ? partnerDivider(sideWidth / 2, reach(players[0]), sideWidth - reach(players[1])) : null
    ),
  };
}
