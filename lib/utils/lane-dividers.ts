type Point = [x: number, y: number];

const CORNER_EM = 0.4;
/** A bend smaller than this is left out: the line stays far enough from the letters without it. */
const SNAP_EM = 0.2;

/** Where the line between two partners runs: beside each one's name, then between their scores. */
export interface PartnerDivider {
  /** Right of the first partner's name, and left of the second's. */
  first: number;
  second: number;
  middle: number;
}

/** Keeps to the middle unless a name reaches past it, and then turns far enough for two full corners. */
export function partnerDivider(middle: number, firstEnd: number, secondStart: number): PartnerDivider {
  const bend = (past: number) => (past <= SNAP_EM ? 0 : Math.max(past, 2 * CORNER_EM));
  return { first: middle + bend(firstEnd - middle), second: middle - bend(middle - secondStart), middle };
}

/** The path of a partner divider, turning between the names at `between` and, unless null, back under them at `under`. */
export function partnerPath(
  { first, second, middle }: PartnerDivider,
  { top, between, under, bottom }: { top: number; between: number; under: number | null; bottom: number }
): string {
  return roundedPath([
    [first, top], [first, between], [second, between],
    ...(under === null ? [[second, bottom] as Point] : [[second, under], [middle, under], [middle, bottom]] as Point[]),
  ]);
}

function roundedPath(points: Point[]): string {
  // Straight through a point that is no corner.
  const corners = points.filter(([x, y], index) => {
    const previous = points[index - 1];
    const next = points[index + 1];
    if (!previous || !next) return true;
    return !(previous[0] === x && next[0] === x) && !(previous[1] === y && next[1] === y);
  });
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const at = ([x, y]: Point) => `${round(x)} ${round(y)}`;
  const toward = ([x, y]: Point, [toX, toY]: Point): Point => [
    x + Math.sign(toX - x) * CORNER_EM, y + Math.sign(toY - y) * CORNER_EM,
  ];
  return corners.map((point, index) => {
    if (index === 0) return `M${at(point)}`;
    if (index === corners.length - 1) return `L${at(point)}`;
    return `L${at(toward(point, corners[index - 1]))}Q${at(point)} ${at(toward(point, corners[index + 1]))}`;
  }).join('');
}
