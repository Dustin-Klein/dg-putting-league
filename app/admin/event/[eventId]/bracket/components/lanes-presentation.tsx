import type { LaneBoardState } from '@/lib/hooks/use-lane-board';
import type { LaneBoard as LaneBoardData } from '@/lib/types/lane-board';
import { cn } from '@/lib/utils/utils';
import { LaneBoard } from './lane-board';
import { PresentationOverlay } from './presentation-overlay';
import { ViewSwitch } from './view-switch';

interface LanesPresentationProps {
  lanes: LaneBoardState;
  stageName: string;
  onExit: () => void;
  /** Shows the scoring codes: this event's own and its partner's. Leave out on public pages. */
  accessCodes?: { own?: string; partner: string | null };
}

/** Full-screen "Present on TV" lane board. Always dark. */
export function LanesPresentation({ lanes, stageName, onExit, accessCodes }: LanesPresentationProps) {
  // On wide screens 1em is 16px at 1920x1080 and follows whichever side is shorter than 16:9, so the board fits.
  return (
    <div className="dark fixed inset-0 z-40 overflow-y-auto bg-background text-foreground min-[1200px]:text-[length:min(calc(100vw/120),calc(100dvh/67.5))]">
      <PresentationOverlay
        stageName={stageName}
        viewSwitch={<ViewSwitch view={lanes.view} onChange={lanes.setView} />}
        onRefresh={lanes.refresh}
        isRefreshing={lanes.isRefreshing}
        onExit={onExit}
      />
      <header className="flex min-h-[4em] flex-wrap items-center justify-between gap-x-[2em] bg-board px-4 py-2 min-[1200px]:h-[6em] min-[1200px]:flex-nowrap min-[1200px]:px-[3em] min-[1200px]:py-0">
        <h1 className="min-w-0 truncate font-score text-[1.75em] font-bold min-[1200px]:text-[2.625em]">{lanes.board?.title}</h1>
        {lanes.board && accessCodes && <AccessCodes board={lanes.board} codes={accessCodes} />}
      </header>
      <div className="px-4 pt-4 pb-14 min-[1200px]:mx-auto min-[1200px]:w-[114em] min-[1200px]:px-0 min-[1200px]:pt-[1.5em] min-[1200px]:pb-0">
        <LaneBoard board={lanes.board} failed={lanes.failed} isRefreshing={lanes.isRefreshing} refresh={lanes.refresh} />
      </div>
    </div>
  );
}

/** The total length, in characters, that fits beside the title at full size. */
const FULL_SIZE_CHARS = 25;

function AccessCodes({ board, codes }: { board: LaneBoardData; codes: NonNullable<LanesPresentationProps['accessCodes']> }) {
  const own = board.event_status === 'bracket' ? codes.own : undefined;
  const partner = board.partner_event_id ? codes.partner : null;
  const [main, secondChance] = board.event === 'main' ? [own, partner] : [partner, own];
  if (!main && !secondChance) return null;

  const length = (main?.length ?? 0) + (secondChance?.length ?? 0);
  const size = 3.125 * Math.min(1, FULL_SIZE_CHARS / length);
  const code = (value: string) => (
    <b className="min-w-0 font-score leading-none font-bold tracking-[0.1em] wrap-anywhere" style={{ fontSize: `${size}em` }}>
      {value}
    </b>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-[1.125em] text-[0.75em] min-[1200px]:max-w-[70%] min-[1200px]:shrink-0 min-[1200px]:flex-nowrap min-[1200px]:text-[1em]">
      <span className="shrink-0 text-[1.375em] text-muted-foreground">Score your match at /score</span>
      {main && code(main)}
      {secondChance && (
        <span className={cn('flex min-w-0 items-center gap-x-[1.125em] text-info', main && 'ml-[1.75em]')}>
          <span className="shrink-0 text-[1.3125em] font-semibold">Second chance</span>
          {code(secondChance)}
        </span>
      )}
    </div>
  );
}
