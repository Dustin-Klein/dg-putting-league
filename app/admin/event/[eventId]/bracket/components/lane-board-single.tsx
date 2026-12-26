import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { LaneBoardLane } from '@/lib/types/lane-board';
import { cn } from '@/lib/utils/utils';
import { LaneScorecard } from './lane-column';
import { LaneSummary } from './lane-strip';

/** Width of the `MoreLanes` fade (`w-8`), kept clear of the selected lane. */
const FADE_PX = 32;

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
    scroller.scrollLeft = Math.min(
      left - FADE_PX,
      Math.max(scroller.scrollLeft, left + width + FADE_PX - scroller.clientWidth)
    );
  }, [selected.id]);
  const hidden = useHiddenEnds(strip, lanes);

  return (
    <div className="@container">
      <div className="group relative">
        <div ref={strip} role="group" aria-label="Lanes" className="relative flex overflow-x-auto">
          {lanes.map((lane) => (
            <LaneButton key={lane.id} lane={lane} pressed={lane === selected} onClick={() => setSelectedId(lane.id)} />
          ))}
        </div>
        {hidden.left && <MoreLanes side="left" />}
        {hidden.right && <MoreLanes side="right" />}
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

/** Which ends of the strip have lanes scrolled out of view. */
function useHiddenEnds(strip: RefObject<HTMLDivElement | null>, lanes: LaneBoardLane[]) {
  const [hidden, setHidden] = useState({ left: false, right: false });
  const firstId = lanes[0].id;
  const lastId = lanes[lanes.length - 1].id;
  useEffect(() => {
    const root = strip.current;
    const first = root?.firstElementChild;
    const last = root?.lastElementChild;
    if (!root || !first || !last) return;
    // Under 1, because a button resting at the edge can miss it by part of a pixel.
    const threshold = 0.95;
    const observer = new IntersectionObserver((entries) => {
      for (const { target, intersectionRatio } of entries) {
        const out = intersectionRatio < threshold;
        if (target === first) setHidden((ends) => ({ ...ends, left: out }));
        if (target === last) setHidden((ends) => ({ ...ends, right: out }));
      }
    }, { root, threshold });
    observer.observe(first);
    observer.observe(last);
    return () => observer.disconnect();
  }, [strip, firstId, lastId]);
  return hidden;
}

/** A fade and an arrow over the edge of the strip. Out of the way of taps and of a focus ring. */
function MoreLanes({ side }: { side: 'left' | 'right' }) {
  const Arrow = side === 'left' ? ChevronLeft : ChevronRight;
  return (
    <div
      aria-hidden="true"
      data-testid={`more-lanes-${side}`}
      className={cn(
        'pointer-events-none absolute inset-y-0 flex w-8 items-center from-background from-25% to-transparent group-has-focus-visible:hidden',
        side === 'left' ? 'left-0 justify-start bg-linear-to-r' : 'right-0 justify-end bg-linear-to-l'
      )}
    >
      <Arrow className="size-4 text-muted-foreground" />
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
