import { createContext, useContext, type ReactNode } from 'react';
import { PlayerLink } from '@/components/player-link';
import type { LaneBoardLane, LaneBoardMatch, LaneBoardSide } from '@/lib/types/lane-board';
import {
  FRAME_COLUMN_EM, NAME_LINE_HEIGHT, NAMES_MARGIN_EM, NAMES_PADDING_EM, STAGGERED_GAP_EM, visibleRows, type LaneBoardLayout,
} from '@/lib/utils/lane-board-layout';
import { partnerPath } from '@/lib/utils/lane-dividers';
import {
  fitNames, fitStaggeredNames, nameLines, scorecardRows, shortTeamName, stacksNames, staggersNames,
  type ScorecardRow, type StaggeredNames,
} from '@/lib/utils/lane-scorecard';
import { cn } from '@/lib/utils/utils';
import { LaneBasket } from './lane-basket';

/** Width of one side of a scorecard shown alone, on a 320px wide phone. */
const SINGLE_SIDE_EM = 12.3;

const TONES = {
  playing: { text: 'text-success', bar: 'bg-success', row: 'bg-success/15' },
  secondChance: { text: 'text-info', bar: 'bg-info', row: 'bg-info/15' },
  called: { text: 'text-warning', bar: 'bg-warning', row: '' },
  open: { text: 'text-muted-foreground', bar: 'bg-border', row: '' },
};

// By the match's own event: a borrowed lane stays `lent: 'now'` after the main event ends.
export function laneTone(match: LaneBoardMatch | null) {
  if (!match) return TONES.open;
  if (match.status === 'called') return TONES.called;
  return match.event === 'second_chance' ? TONES.secondChance : TONES.playing;
}

function laneTag({ match, lent }: LaneBoardLane): string | null {
  if (match ? match.event === 'second_chance' : lent) return 'Second chance';
  return lent === 'after_match' ? 'Second chance is next here' : null;
}

export const LaneViewerContext = createContext<{ myPlayerId?: string; linkPlayers?: boolean }>({});

const YOU_TAG = 'rounded bg-foreground font-sans font-bold text-background';
const YOU_EM = 1.1;

/** `You` over the pole of a lane's basket, which the drawing leaves clear. The parent is `relative`. */
export function MyLaneMark({ match, className }: { match: LaneBoardMatch | null; className: string }) {
  const { myPlayerId } = useContext(LaneViewerContext);
  if (!myPlayerId || !match?.sides.some(({ players }) => players.some((player) => player.player_id === myPlayerId))) return null;
  return <span className={cn(YOU_TAG, 'absolute bottom-0 left-1/2 -translate-x-1/2 px-[0.35em] leading-[1.35]', className)}>You </span>;
}

interface LaneColumnProps {
  lane: LaneBoardLane;
  widthEm: number;
  /** Largest font size of a name. */
  nameEm: number;
  /** The same in a doubles lane, and the height of the names over the scores. */
  staggered: LaneBoardLayout['staggered'];
  /** Name the lane on its scorecard instead of drawing its basket, which is in the strip above. */
  plate?: boolean;
}

/** A player's short name, with the full one for screen readers and on hover. */
export function ShortName({ name, short }: { name: string; short: string }) {
  if (short === name) return <>{name}</>;
  return (
    <span title={name} className="relative">
      <span className="sr-only">{name}</span>
      <span aria-hidden="true">{short}</span>
    </span>
  );
}

/** One lane as a basket over its scorecard. Sized in `em`; the board sets the shared heights as variables. */
export function LaneColumn({ lane, widthEm, nameEm, staggered, plate = false }: LaneColumnProps) {
  const { label, match } = lane;
  return (
    <li className="flex min-w-0 flex-col text-center">
      <h2 className="sr-only">{label}</h2>
      {!plate && (
        <div className="relative mx-auto h-[12.25em] shrink-0">
          <LaneBasket label={label} className={cn('h-full', laneTone(match).text, !match && 'opacity-60')} />
          <MyLaneMark match={match} className="text-[1.4em]" />
        </div>
      )}
      <LaneScorecard lane={lane} widthEm={widthEm} nameEm={nameEm} staggered={staggered} plate={plate} />
    </li>
  );
}

/**
 * Names on top, frames reading down, totals at the bottom. Sized in `em`; the parent is a flex column.
 * Without `widthEm` it is a lane shown alone in a card that may scroll: it adds the round name and
 * shows every frame.
 */
export function LaneScorecard({
  lane, widthEm, nameEm, staggered, plate = false,
}: Pick<LaneColumnProps, 'lane'> & Partial<LaneColumnProps>) {
  const { label, maintenance, match } = lane;
  const single = widthEm === undefined;
  const tone = laneTone(match);
  const tag = laneTag(lane);
  return (
    <>
      <div
        className={cn(
          'flex min-h-[var(--card-height,32.9em)] flex-1 flex-col pb-[0.625em]',
          !single && 'rounded-t-[1.25em] bg-linear-to-b from-card to-background'
        )}
      >
        {(tag || !single) && (
          <div className={cn('flex h-[2.625em] shrink-0 items-stretch', !single && 'overflow-hidden rounded-t-[1.25em]')}>
            {plate && (
              <span aria-hidden="true" className={cn('flex items-center px-[1em] text-background', tone.bar)}>
                <span className="font-score text-[1.5em] font-bold whitespace-nowrap">{label}</span>
              </span>
            )}
            {tag && (
              <p className="flex min-w-0 flex-1 items-center justify-center bg-info/15 text-info">
                <span className="truncate text-[1.3125em] font-bold">{tag}</span>
              </p>
            )}
          </div>
        )}
        {single && match && <p className="pt-[0.857em] text-[1.273em] text-muted-foreground">{match.round_name}</p>}
        {match ? (
          <Scorecard
            label={label}
            match={match}
            rows={single ? scorecardRows(match) : visibleRows(match)}
            rowTone={cn(tone.row, tone.text)}
            sideEm={single ? SINGLE_SIDE_EM : (widthEm - FRAME_COLUMN_EM) / 2}
            nameEm={nameEm}
            staggered={staggered}
          />
        ) : (
          <p className="my-auto text-[1.625em] font-semibold text-muted-foreground">{maintenance ? 'Maintenance' : 'Open'}</p>
        )}
      </div>
      <div className={cn('h-[0.375em] shrink-0 rounded-full', tone.bar, single && 'mx-[1.45em]')} />
      {match && <Totals match={match} />}
    </>
  );
}

interface ScorecardProps {
  label: string;
  match: LaneBoardMatch;
  rows: ScorecardRow[];
  rowTone: string;
  sideEm: number;
  nameEm?: number;
  /** Without it, doubles names share a line. */
  staggered?: LaneBoardLayout['staggered'];
}

function Scorecard({ label, match, rows, rowTone, sideEm, nameEm, staggered }: ScorecardProps) {
  const { myPlayerId, linkPlayers } = useContext(LaneViewerContext);
  const stacked = stacksNames(match.sides);
  const doubles = staggered && staggersNames(match.sides)
    ? { ...staggered, ...fitStaggeredNames(match.sides, sideEm, staggered.nameEm, myPlayerId) }
    : null;
  // Names smaller than another lane's spread out a little, and move down to stay near their scores.
  const spareEm = doubles ? 2 * (doubles.nameEm - doubles.size) * NAME_LINE_HEIGHT : 0;
  const gapEm = STAGGERED_GAP_EM + spareEm / 4;
  const namesTopEm = NAMES_PADDING_EM + spareEm * 0.75;
  const { condensed, size } = doubles ? { condensed: true, size: doubles.size } : fitNames(match.sides, sideEm, nameEm);
  const header = cn('relative min-w-0 leading-[1.3] font-semibold [text-rendering:geometricPrecision]', condensed && 'font-score');
  const link = (playerNumber: number | null | undefined, children: ReactNode) => (
    <PlayerLink playerNumber={linkPlayers ? playerNumber : undefined} className="block">{children}</PlayerLink>
  );
  // Out of the flow, in space the layout leaves empty.
  const youTag = (className: string) => (
    <span className={cn(YOU_TAG, 'absolute px-[0.25em]', className)} style={{ fontSize: `${YOU_EM / size}em` }}>You</span>
  );

  const names = (side: LaneBoardSide) => (
    <SideCells stacked={stacked}>
      {side.players.length === 0 && <span role="columnheader" className="text-[1.375em] text-muted-foreground">TBD</span>}
      {side.players.map(({ id, player_id, name, player_number }) => {
        const isMe = !!myPlayerId && player_id === myPlayerId;
        return (
          <span
            key={id}
            role="columnheader"
            title={name}
            // Both sides' stacked names meet the frame column, so the fill shows which one the tag is on.
            className={cn(header, doubles && 'self-start', isMe && stacked && 'bg-foreground text-background')}
            style={{ fontSize: `${size}em` }}
          >
            {link(player_number, nameLines(name, stacked).map((line, index) => <span key={index} className="block truncate">{line} </span>))}
            {isMe && youTag(stacked
              ? cn('inset-y-0 flex items-center', side === match.sides[0] ? 'left-full rounded-l-none' : 'right-full rounded-r-none')
              : 'top-full left-1/2 -translate-x-1/2 leading-[1.2]')}
          </span>
        );
      })}
    </SideCells>
  );

  const staggeredNames = (side: LaneBoardSide, { size, inset, tagged }: StaggeredNames) => (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start" style={{ rowGap: `${gapEm}em` }}>
      {side.players.map(({ id, player_id, name, short_name, player_number }, slot) => {
        const isMe = !!myPlayerId && player_id === myPlayerId;
        return (
          <span
            key={id}
            role="columnheader"
            title={name}
            // Centered over the player's own scores, growing toward the partner's when wider.
            className={cn(header, 'max-w-full min-w-1/2', slot === 0 ? 'justify-self-start' : 'justify-self-end')}
            style={{ fontSize: `${size}em`, paddingInline: `${inset / size}em` }}
          >
            <span className={cn('relative inline-block max-w-full align-top', isMe && !tagged && 'bg-foreground text-background')}>
              {link(player_number, <span className="block truncate"><ShortName name={name} short={short_name ?? name} /> </span>)}
              {isMe && (tagged
                ? youTag(cn('top-1/2 -translate-y-1/2 leading-[1.2]', slot === 0 ? 'left-full ml-[0.27em]' : 'right-full mr-[0.27em]'))
                : <span className="sr-only">You</span>)}
            </span>
          </span>
        );
      })}
    </div>
  );
  const sideNames = (index: 0 | 1) => {
    const side = match.sides[index];
    return doubles && side.players.length === 2 ? staggeredNames(side, doubles) : names(side);
  };

  return (
    <>
      <div role="table" aria-label={`${label} scores`} className="relative">
        <div
          role="row"
          className={cn(
            'mb-[0.25em] grid min-h-[var(--names-height,5.2em)] grid-cols-[1fr_2.75em_1fr] border-b-[0.125em] py-[0.75em]',
            // The dividers run on into the scores.
            doubles && 'border-transparent'
          )}
          style={doubles ? { paddingTop: `${namesTopEm}em` } : undefined}
        >
          {sideNames(0)}
          <span role="columnheader"><span className="sr-only">Frame</span></span>
          {sideNames(1)}
        </div>
        {match.status === 'playing' &&
          rows.map((row) => <FrameRow key={row.number} row={row} sides={match.sides} tone={rowTone} />)}
        {doubles && (
          <Dividers
            names={doubles}
            sideEm={sideEm}
            topEm={namesTopEm}
            gapEm={gapEm}
            namesEm={doubles.namesEm}
            rowEm={doubles.rowEm}
            rowCount={match.status === 'playing' ? rows.length : 0}
          />
        )}
      </div>
      {match.status === 'playing' ? (
        <p className="sr-only">Playing</p>
      ) : (
        <p className="my-auto text-[2.375em] leading-tight font-bold text-warning">Head to {label.toLowerCase()}</p>
      )}
    </>
  );
}

function FrameRow({ row, sides, tone }: { row: ScorecardRow; sides: LaneBoardMatch['sides']; tone: string }) {
  const current = row.state === 'current';
  const { frame } = row;
  if (!frame) {
    // One empty cell per name column, so the frame's name is read under "Frame" and not under a player.
    const blanks = (side: LaneBoardSide) =>
      Array.from({ length: Math.max(1, side.players.length) }, (_, index) => <span key={index} role="cell" />);
    return (
      <div role="row" className={cn('flex h-[var(--row-height,4em)] items-center justify-center', current ? tone : 'text-muted-foreground opacity-55')}>
        {blanks(sides[0])}
        <span role="rowheader" aria-label={row.name} className={cn('text-[length:min(1.25em,calc(var(--row-height,4em)*0.6))]', current ? 'font-bold' : 'font-medium')}>
          {current ? row.name : row.shortName}
        </span>
        {blanks(sides[1])}
      </div>
    );
  }
  const scores = (side: LaneBoardSide) => (
    <SideCells>
      {side.players.map(({ id }) => {
        const score = frame.scores[id];
        return (
          <span
            key={id}
            role="cell"
            className={cn(
              'font-score text-[length:min(var(--score-size,2.375em),calc(var(--row-height,4em)*0.76))] leading-none font-bold tabular-nums',
              score?.perfect ? 'text-foreground' : 'text-muted-foreground'
            )}
          >
            {score ? score.points : '–'}
          </span>
        );
      })}
    </SideCells>
  );
  return (
    <div
      role="row"
      className={cn('grid h-[var(--row-height,4em)] grid-cols-[1fr_2.75em_1fr] items-center', current ? tone : 'text-muted-foreground')}
    >
      {scores(sides[0])}
      <span role="rowheader" aria-label={row.name} className={cn('text-[length:min(1.25em,calc(var(--row-height,4em)*0.6))]', current ? 'font-bold' : 'font-medium')}>
        {row.shortName}
      </span>
      {scores(sides[1])}
    </div>
  );
}

/** One equal column per player, so a side's names and scores line up, or one line per player. */
function SideCells({ stacked = false, children }: { stacked?: boolean; children: ReactNode }) {
  return <div className={cn('grid min-w-0', stacked ? 'content-center' : 'auto-cols-[minmax(0,1fr)] grid-flow-col')}>{children}</div>;
}

interface DividersProps {
  names: StaggeredNames;
  sideEm: number;
  /** Where the names start, and the space between partners' names. */
  topEm: number;
  gapEm: number;
  /** Height of the names, and of each row under them. */
  namesEm: number;
  rowEm: number;
  /** None on a called lane. */
  rowCount: number;
}

/** From the middle of a row up to the line between the teams, clear of the frame's number. */
const NUMBER_EM = 0.95;
/** Space over the lines. */
const START_EM = 0.1;

/** Lines around each player's name and scores, over the whole table and one unit to an `em`. */
function Dividers({ names: { size, tagged, dividers }, sideEm, topEm, gapEm, namesEm, rowEm, rowCount }: DividersProps) {
  const width = 2 * sideEm + FRAME_COLUMN_EM;
  const rowsTop = namesEm + NAMES_MARGIN_EM;
  const height = rowCount > 0 ? rowsTop + rowCount * rowEm : namesEm;
  const line = size * NAME_LINE_HEIGHT;
  const turns = {
    top: START_EM,
    // Halfway from a g or y to the capitals under it, or between the fills of names without a tag.
    between: topEm + line + gapEm / 2 + (tagged ? 0.15 * size : 0),
    // Without scores there is no middle to return to.
    under: rowCount > 0 ? topEm + 2 * line + gapEm + 0.35 : null,
    bottom: height,
  };
  // Down to the first frame's number: the numbers carry the line on from there.
  const teamsEnd = rowCount > 0 ? rowsTop + rowEm / 2 - NUMBER_EM : height;
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute top-0 left-0 w-full text-muted-foreground opacity-50"
      style={{ height: `${height}em` }}
      fill="none"
      stroke="currentColor"
      strokeWidth="0.125"
      strokeLinecap="round"
    >
      {dividers.map((divider, index) => divider && (
        <path
          key={index}
          transform={index === 1 ? `translate(${sideEm + FRAME_COLUMN_EM})` : undefined}
          d={partnerPath(divider, turns)}
        />
      ))}
      <path d={`M${width / 2} ${START_EM}V${teamsEnd}`} />
    </svg>
  );
}

function Totals({ match }: { match: LaneBoardMatch }) {
  const [first, second] = match.sides;
  const total = ({ score, players }: LaneBoardSide, other: LaneBoardSide) => (
    <b className={cn(match.status === 'playing' && (score ?? 0) < (other.score ?? 0) && 'text-muted-foreground')}>
      <span className="sr-only">{shortTeamName(players.map(({ name }) => name)) || 'TBD'} </span>
      {match.status === 'playing' ? score ?? 0 : '–'}
    </b>
  );
  return (
    <div role="group" aria-label="Totals" className="shrink-0 pt-[1em]">
      <div className="grid grid-cols-2 gap-[0.34em] font-score text-[length:var(--total-size,8em)] leading-none font-bold tabular-nums">
        {total(first, second)}
        {total(second, first)}
      </div>
    </div>
  );
}
