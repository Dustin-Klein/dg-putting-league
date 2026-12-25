import type { ReactNode } from 'react';
import type { LaneBoardLane, LaneBoardMatch, LaneBoardSide } from '@/lib/types/lane-board';
import { FRAME_COLUMN_EM, visibleRows } from '@/lib/utils/lane-board-layout';
import { fitNames, nameLines, scorecardRows, shortTeamName, stacksNames, type ScorecardRow } from '@/lib/utils/lane-scorecard';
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

interface LaneColumnProps {
  lane: LaneBoardLane;
  widthEm: number;
  /** Largest font size of a name. */
  nameEm: number;
  /** Name the lane on its scorecard instead of drawing its basket, which is in the strip above. */
  plate?: boolean;
}

/** One lane as a basket over its scorecard. Sized in `em`; the board sets the shared heights as variables. */
export function LaneColumn({ lane, widthEm, nameEm, plate = false }: LaneColumnProps) {
  const { label, match } = lane;
  return (
    <li className="flex min-w-0 flex-col text-center">
      <h2 className="sr-only">{label}</h2>
      {!plate && (
        <LaneBasket label={label} className={cn('mx-auto h-[12.25em] shrink-0', laneTone(match).text, !match && 'opacity-60')} />
      )}
      <LaneScorecard lane={lane} widthEm={widthEm} nameEm={nameEm} plate={plate} />
    </li>
  );
}

/**
 * Names on top, frames reading down, totals at the bottom. Sized in `em`; the parent is a flex column.
 * Without `widthEm` it is a lane shown alone in a card that may scroll: it adds the round name and
 * shows every frame.
 */
export function LaneScorecard({ lane, widthEm, nameEm, plate = false }: Pick<LaneColumnProps, 'lane'> & Partial<LaneColumnProps>) {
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
}

function Scorecard({ label, match, rows, rowTone, sideEm, nameEm }: ScorecardProps) {
  const stacked = stacksNames(match.sides);
  const { condensed, size } = fitNames(match.sides, sideEm, nameEm);
  const names = (side: LaneBoardSide) => (
    <SideCells stacked={stacked}>
      {side.players.length === 0 && <span role="columnheader" className="text-[1.375em] text-muted-foreground">TBD</span>}
      {side.players.map(({ id, name }) => (
        <span
          key={id}
          role="columnheader"
          title={name}
          className={cn('min-w-0 leading-[1.3] font-semibold [text-rendering:geometricPrecision]', condensed && 'font-score')}
          style={{ fontSize: `${size}em` }}
        >
          {nameLines(name, stacked).map((line, index) => <span key={index} className="block truncate">{line} </span>)}
        </span>
      ))}
    </SideCells>
  );

  return (
    <>
      <div role="table" aria-label={`${label} scores`}>
        <div role="row" className="mb-[0.25em] grid min-h-[var(--names-height,5.2em)] grid-cols-[1fr_2.75em_1fr] border-b-[0.125em] py-[0.75em]">
          {names(match.sides[0])}
          <span role="columnheader"><span className="sr-only">Frame</span></span>
          {names(match.sides[1])}
        </div>
        {match.status === 'playing' &&
          rows.map((row) => <FrameRow key={row.number} row={row} sides={match.sides} tone={rowTone} />)}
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
