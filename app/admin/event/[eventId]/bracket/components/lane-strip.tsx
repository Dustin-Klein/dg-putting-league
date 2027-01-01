import { useEffect, useState, type CSSProperties } from 'react';
import type { LaneBoardLane } from '@/lib/types/lane-board';
import {
  columnWidths, LANE_GAP_EM, laneBoardLayout, lanesOnPage, pageCount, STRIP_COLUMNS,
} from '@/lib/utils/lane-board-layout';
import { cn } from '@/lib/utils/utils';
import { LaneBasket } from './lane-basket';
import { LaneColumn, laneTone, MyLaneMark } from './lane-column';

const PAGE_MS = 15_000;
/** Rounded down, so the columns never add up to more than the board. */
const em = (size: number) => `${Math.floor(size * 100) / 100}em`;

/**
 * Lanes side by side, sized in `em` of the board. Up to 4 get a column each. With more, a strip keeps
 * every lane's basket and totals in view, over the scorecards of the lanes with a match, 4 at a time.
 */
export function WideLanes({ lanes }: { lanes: LaneBoardLane[] }) {
  const { columns, strip, rowEm, namesEm, nameEm, staggered, scoreEm, cardEm, totalEm } = laneBoardLayout(lanes);
  const pages = strip ? pageCount(columns) : 1;
  const [turned, setPage] = useState(0);
  const page = Math.min(turned, pages - 1);
  useEffect(() => {
    if (pages === 1) return;
    const timer = setInterval(() => setPage((current) => (Math.min(current, pages - 1) + 1) % pages), PAGE_MS);
    return () => clearInterval(timer);
  }, [pages]);

  const shown = strip ? lanesOnPage(columns, page) : columns;
  const widths = columnWidths(shown);
  const sizes = {
    '--row-height': em(rowEm), '--names-height': em(namesEm), '--card-height': em(cardEm),
    '--score-size': em(scoreEm), '--total-size': em(totalEm),
    gridTemplateColumns: widths.map(em).join(' '), columnGap: em(LANE_GAP_EM),
  } as CSSProperties;
  return (
    <>
      {strip && <LaneStrip lanes={lanes} shown={shown} basketEm={strip.basketEm} />}
      {shown.length > 0 ? (
        <ul aria-label={strip ? 'Scorecards' : 'Lanes'} style={sizes} className="grid justify-center">
          {shown.map((lane, index) => (
            <LaneColumn
              key={lane.id}
              lane={lane}
              widthEm={widths[index]}
              nameEm={nameEm}
              staggered={staggered}
              plate={!!strip}
            />
          ))}
        </ul>
      ) : (
        <p className="py-[4em] text-center text-[1.625em] font-semibold text-muted-foreground">No matches on the lanes</p>
      )}
    </>
  );
}

function LaneStrip({ lanes, shown, basketEm }: { lanes: LaneBoardLane[]; shown: LaneBoardLane[]; basketEm: number }) {
  return (
    <ul
      aria-label="Lanes"
      style={{ gridTemplateColumns: `repeat(${Math.min(lanes.length, STRIP_COLUMNS)}, minmax(0, 1fr))` }}
      className="mb-[1em] grid gap-x-[0.5em]"
    >
      {lanes.map((lane) => (
        <li
          key={lane.id}
          style={{ height: em(basketEm + 3.5) }}
          className={cn('flex min-w-0 flex-col items-center overflow-hidden rounded-[1em] pt-[0.5em]', shown.includes(lane) && 'bg-card')}
        >
          <div className="flex flex-col items-center text-[1.55em]">
            <LaneSummary lane={lane} basketStyle={{ height: em(basketEm / 1.55) }} showLoan />
          </div>
        </li>
      ))}
    </ul>
  );
}

interface LaneSummaryProps {
  lane: LaneBoardLane;
  basketClassName?: string;
  basketStyle?: CSSProperties;
  /** Say "Second chance" instead of "Open" on a lent lane, where there is room for it. */
  showLoan?: boolean;
}

/** A lane's basket over its totals, or over its state in words. Sized in `em`; the parent is a flex column. */
export function LaneSummary({ lane, basketClassName, basketStyle, showLoan = false }: LaneSummaryProps) {
  const { label, maintenance, lent, match } = lane;
  const totals = match?.sides.map(({ score }) => score ?? 0).join('–') ?? '';
  return (
    <>
      <span className="sr-only">{label} </span>
      <span className={cn('relative block shrink-0', basketClassName)} style={basketStyle}>
        <LaneBasket label={label} className={cn('h-full', laneTone(match).text, !match && 'opacity-60')} />
        <MyLaneMark match={match} className="text-[0.72em]" />
      </span>
      {match?.event === 'second_chance' && <span className="sr-only">Second chance </span>}
      {match?.status === 'playing' ? (
        // Three-digit totals are wider than a phone's lane button at the usual size.
        <span className={cn('font-score font-bold tabular-nums', totals.length > 5 ? 'text-[1.25em] leading-[1.2]' : 'text-[1.5em] leading-none')}>
          {totals}
        </span>
      ) : (
        <span className={cn('text-[0.75em] leading-[2] font-semibold', match ? 'text-warning' : 'text-muted-foreground')}>
          {match ? 'Called' : maintenance ? 'Maintenance' : showLoan && lent ? 'Second chance' : 'Open'}
        </span>
      )}
    </>
  );
}
