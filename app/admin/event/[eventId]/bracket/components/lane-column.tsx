import type { ReactNode } from 'react';
import type { LaneBoardLane, LaneBoardMatch, LaneBoardSide } from '@/lib/types/lane-board';
import { fitNames, scorecardRows, shortTeamName, splitName, type ScorecardRow } from '@/lib/utils/lane-scorecard';
import { cn } from '@/lib/utils/utils';
import { LaneBasket } from './lane-basket';

/** Width of one side of a scorecard when four lanes share the board. */
const SIDE_EM = 11.8;
/** The same for a lane shown alone, on a 320px wide phone. */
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
  if (match ? match.event === 'second_chance' : lent === 'now') return 'Second chance';
  return lent === 'after_match' ? 'Second chance is next here' : null;
}

/** One lane as a basket over its scorecard. Sized in `em`. */
export function LaneColumn({ lane }: { lane: LaneBoardLane }) {
  const { label, match } = lane;
  return (
    <li className="flex min-w-0 flex-col text-center">
      <h2 className="sr-only">{label}</h2>
      <LaneBasket label={label} className={cn('mx-auto h-[12.25em] shrink-0', laneTone(match).text, !match && 'opacity-60')} />
      <LaneScorecard lane={lane} />
    </li>
  );
}

/**
 * Names on top, frames reading down, totals at the bottom. Sized in `em`; the parent is a flex column.
 * `single` is for a lane shown alone in a card: it adds the round name.
 */
export function LaneScorecard({ lane, single = false }: { lane: LaneBoardLane; single?: boolean }) {
  const { label, maintenance, match } = lane;
  const tone = laneTone(match);
  const tag = laneTag(lane);
  return (
    <>
      <div
        className={cn(
          'flex min-h-[32.9em] flex-1 flex-col pb-[0.625em]',
          !single && 'rounded-t-[1.25em] bg-linear-to-b from-card to-background'
        )}
      >
        {(tag || !single) && (
          <div className="h-[2.625em] shrink-0">
            {tag && (
              <p className={cn('flex h-full items-center justify-center bg-info/15 text-info', !single && 'rounded-t-[1.25em]')}>
                <span className="text-[1.3125em] font-bold">{tag}</span>
              </p>
            )}
          </div>
        )}
        {single && match && <p className="pt-[0.857em] text-[1.273em] text-muted-foreground">{match.round_name}</p>}
        {match ? (
          <Scorecard label={label} match={match} rowTone={cn(tone.row, tone.text)} sideEm={single ? SINGLE_SIDE_EM : SIDE_EM} />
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
  rowTone: string;
  sideEm: number;
}

function Scorecard({ label, match, rowTone, sideEm }: ScorecardProps) {
  const { condensed, size } = fitNames(match.sides, sideEm);
  const names = (side: LaneBoardSide) => (
    <SideCells>
      {side.players.length === 0 && <span role="columnheader" className="text-[1.375em] text-muted-foreground">TBD</span>}
      {side.players.map(({ id, name }) => (
        <span
          key={id}
          role="columnheader"
          title={name}
          className={cn('min-w-0 leading-[1.3] font-semibold [text-rendering:geometricPrecision]', condensed && 'font-score')}
          style={{ fontSize: `${size}em` }}
        >
          {splitName(name).map((line, index) => <span key={index} className="block truncate">{line} </span>)}
        </span>
      ))}
    </SideCells>
  );

  return (
    <>
      <div role="table" aria-label={`${label} scores`}>
        <div role="row" className="mb-[0.25em] grid min-h-[5.2em] grid-cols-[1fr_2.75em_1fr] border-b-[0.125em] py-[0.75em]">
          {names(match.sides[0])}
          <span role="columnheader"><span className="sr-only">Frame</span></span>
          {names(match.sides[1])}
        </div>
        {match.status === 'playing' &&
          scorecardRows(match).map((row) => <FrameRow key={row.number} row={row} sides={match.sides} tone={rowTone} />)}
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
      <div role="row" className={cn('flex h-[4em] items-center justify-center', current ? tone : 'text-muted-foreground opacity-55')}>
        {blanks(sides[0])}
        <span role="rowheader" aria-label={row.name} className={cn('text-[1.25em]', current ? 'font-bold' : 'font-medium')}>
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
              'font-score text-[2.375em] leading-none font-bold tabular-nums',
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
      className={cn('grid h-[4em] grid-cols-[1fr_2.75em_1fr] items-center', current ? tone : 'text-muted-foreground')}
    >
      {scores(sides[0])}
      <span role="rowheader" aria-label={row.name} className={cn('text-[1.25em]', current ? 'font-bold' : 'font-medium')}>
        {row.shortName}
      </span>
      {scores(sides[1])}
    </div>
  );
}

/** One equal column per player, so a side's names and scores line up. */
function SideCells({ children }: { children: ReactNode }) {
  return <div className="grid min-w-0 auto-cols-[minmax(0,1fr)] grid-flow-col">{children}</div>;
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
      <div className="grid grid-cols-2 gap-[0.34em] font-score text-[8em] leading-none font-bold tabular-nums">
        {total(first, second)}
        {total(second, first)}
      </div>
    </div>
  );
}
