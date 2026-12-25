import { useLayoutEffect, useRef, useState } from 'react';
import type { LaneBoardLane } from '@/lib/types/lane-board';
import { cn } from '@/lib/utils/utils';
import { LaneScorecard } from './lane-column';
import { LaneSummary } from './lane-strip';

const startLane = (lanes: LaneBoardLane[]) => lanes.find(({ match }) => match) ?? lanes[0];

/** Every lane as a basket button with its totals, over the scorecard of the chosen one. `lanes` is not empty. */
export function LaneBoardSingle({ lanes }: { lanes: LaneBoardLane[] }) {
  const [selectedId, setSelectedId] = useState(() => startLane(lanes).id);
  const selected = lanes.find(({ id }) => id === selectedId) ?? startLane(lanes);
  if (selected.id !== selectedId) setSelectedId(selected.id);

  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = strip.current;
    const button = scroller?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!scroller || !button) return;
    // Not scrollIntoView, which would also scroll the page.
    const { offsetLeft: left, offsetWidth: width } = button;
    scroller.scrollLeft = Math.min(left, Math.max(scroller.scrollLeft, left + width - scroller.clientWidth));
  }, [selected.id]);

  return (
    <div className="@container">
      <div ref={strip} role="group" aria-label="Lanes" className="relative flex overflow-x-auto">
        {lanes.map((lane) => (
          <LaneButton key={lane.id} lane={lane} pressed={lane === selected} onClick={() => setSelectedId(lane.id)} />
        ))}
      </div>
      {/* 11px on a 390px phone. */}
      <section
        aria-label={selected.label}
        className={cn(
          'flex flex-col overflow-hidden rounded-2xl bg-card pb-[1.45em] text-center text-[length:clamp(10.5px,calc(100cqw/32.5),14px)]',
          selected === lanes[0] && 'rounded-tl-none',
          selected === lanes[lanes.length - 1] && 'rounded-tr-none'
        )}
      >
        <h2 className="sr-only">{selected.label}</h2>
        <LaneScorecard lane={selected} />
      </section>
    </div>
  );
}

function LaneButton({ lane, pressed, onClick }: { lane: LaneBoardLane; pressed: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'flex min-w-19 flex-1 touch-manipulation overflow-hidden flex-col items-center gap-1.5 rounded-t-2xl pt-2 pb-2.5 outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        pressed && 'bg-card'
      )}
    >
      {/* The drawing has blank sides wider than a narrow button. */}
      <LaneSummary lane={lane} basketClassName="-mx-4 h-[5.5rem]" />
    </button>
  );
}
