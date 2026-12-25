import type { LaneBoardState } from '@/lib/hooks/use-lane-board';
import { LaneBoard } from './lane-board';
import { PresentationOverlay } from './presentation-overlay';
import { ViewSwitch } from './view-switch';

interface LanesPresentationProps {
  lanes: LaneBoardState;
  stageName: string;
  onExit: () => void;
}

/** Full-screen "Present on TV" lane board. Always dark. */
export function LanesPresentation({ lanes, stageName, onExit }: LanesPresentationProps) {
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
      <header className="flex h-[4em] items-center justify-between bg-board px-4 min-[1200px]:h-[6em] min-[1200px]:px-[3em]">
        <h1 className="min-w-0 truncate font-score text-[1.75em] font-bold min-[1200px]:text-[2.625em]">{lanes.board?.title}</h1>
      </header>
      <div className="px-4 pt-4 pb-14 min-[1200px]:mx-auto min-[1200px]:w-[114em] min-[1200px]:px-0 min-[1200px]:pt-[1.5em] min-[1200px]:pb-0">
        <LaneBoard board={lanes.board} failed={lanes.failed} isRefreshing={lanes.isRefreshing} refresh={lanes.refresh} />
      </div>
    </div>
  );
}
