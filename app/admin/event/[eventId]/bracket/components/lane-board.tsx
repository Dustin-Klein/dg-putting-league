import type { CSSProperties } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { LaneBoardState } from '@/lib/hooks/use-lane-board';
import type { LaneBoard as LaneBoardData } from '@/lib/types/lane-board';
import { shortTeamName } from '@/lib/utils/lane-scorecard';
import { cn } from '@/lib/utils/utils';
import { LaneColumn } from './lane-column';

const LANES_PER_ROW = 4;

/** What every lane is playing, from `useLaneBoard`. Read-only. */
export function LaneBoard({ board, failed, isRefreshing, refresh }: Pick<LaneBoardState, 'board' | 'failed' | 'isRefreshing' | 'refresh'>) {
  if (!board && failed) {
    return (
      <div role="alert" className="py-12 text-center">
        <p className="text-muted-foreground">Could not load the lanes.</p>
        <Button onClick={refresh} disabled={isRefreshing} className="mt-4">
          <RefreshCw className="size-4" />
          Retry
        </Button>
      </div>
    );
  }
  if (!board) return <Skeleton role="status" aria-label="Loading lanes" className="h-64" />;
  if (board.lanes.length === 0) return <p className="py-12 text-center text-muted-foreground">No lanes in play</p>;

  // Everything inside is sized in `em`: 16px when the board is 1824px wide, as on a 1920px TV.
  return (
    <div className="@container">
      <div className="mx-auto max-w-[30rem] text-[length:calc(min(100cqw,30rem)/26.35)] min-[1200px]:max-w-none min-[1200px]:text-[length:calc(100cqw/114)]">
        <ul
          aria-label="Lanes"
          style={{ '--lanes': Math.min(board.lanes.length, LANES_PER_ROW) } as CSSProperties}
          className="grid gap-x-[2.875em] gap-y-[2em] min-[1200px]:grid-cols-[repeat(var(--lanes),minmax(0,1fr))]"
        >
          {board.lanes.map((lane) => <LaneColumn key={lane.id} lane={lane} />)}
        </ul>
        <OnDeckLine board={board} />
      </div>
    </div>
  );
}

function OnDeckLine({ board }: { board: LaneBoardData }) {
  if (board.on_deck.length === 0) return null;
  const bothInPlay = board.event_status === 'bracket' && board.partner_event_id !== null;
  return (
    <ul
      aria-label="Up next"
      className="flex flex-wrap items-baseline justify-center gap-x-[2.333em] gap-y-[0.25em] pt-[0.833em] pb-[1.25em] text-[1.5em] font-semibold"
    >
      {board.on_deck.map(({ event, position, teams }) => {
        const secondChance = bothInPlay && event === 'second_chance';
        const place = position === 1 ? 'On deck' : 'In the hole';
        return (
          <li key={`${event}-${position}`}>
            <span className={cn('mr-[0.667em]', secondChance ? 'text-info' : 'text-on-deck')}>
              {secondChance ? `Second chance ${place.toLowerCase()}` : place}
            </span>
            {shortTeamName(teams[0])}
            <span className="mx-[0.333em] font-medium text-muted-foreground">vs</span>
            {shortTeamName(teams[1])}
          </li>
        );
      })}
    </ul>
  );
}
