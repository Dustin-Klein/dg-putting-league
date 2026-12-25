'use client';

import { useEffect, useRef, useState } from 'react';
import type { Match } from 'brackets-model';
import { useAutoScale } from '@/lib/hooks/use-auto-scale';
import { useMediaQuery } from '@/lib/hooks/use-media-query';
import { useSecondChanceSignup } from '@/lib/hooks/use-second-chance-signup';
import type { BracketWithTeams } from '@/lib/types/bracket';
import { BracketView } from './bracket-view';
import { PresentationLegend, PresentationOverlay } from './presentation-overlay';
import { SecondChanceRail } from './second-chance-rail';

const RAIL_SCREENS = '(min-width: 1024px) and (min-aspect-ratio: 4/3)';
const SHOW_SECOND_CHANCE_KEY = 'bracket-show-second-chance';

interface PresentationViewProps {
  eventId: string;
  data: BracketWithTeams;
  /** Scale used when auto-fit is off, where 1 is full size. */
  manualScale: number;
  hideFinished: boolean;
  onToggleHideFinished: () => void;
  onMatchClick: (match: Match, displayNumber: number) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  onExit: () => void;
  readOnly?: boolean;
  /** Shows the score panel. Leave out on public pages. */
  accessCode?: string;
}

/** Full-screen "Present on TV" bracket. Mount it when presenting starts: it measures on mount. */
export function PresentationView({
  eventId,
  data,
  manualScale,
  hideFinished,
  onToggleHideFinished,
  onMatchClick,
  onRefresh,
  isRefreshing,
  onExit,
  readOnly,
  accessCode,
}: PresentationViewProps) {
  const [isAutoScale, setIsAutoScale] = useState(true);
  const [isMeasuring, setIsMeasuring] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const { autoScale, recalculate } = useAutoScale(containerRef, contentRef);

  const canShowRail = useMediaQuery(RAIL_SCREENS);
  const { signup, refresh: refreshSignup } = useSecondChanceSignup(eventId, canShowRail);
  const [showSecondChance, setShowSecondChance] = useState(
    () => sessionStorage.getItem(SHOW_SECOND_CHANCE_KEY) === 'true'
  );
  const railSignup = showSecondChance ? signup : null;

  const toggleSecondChance = () => {
    const next = !showSecondChance;
    setShowSecondChance(next);
    sessionStorage.setItem(SHOW_SECOND_CHANCE_KEY, String(next));
    if (next) refreshSignup();
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onExit();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onExit]);

  // Measuring phase: render hidden at scale 1, measure, then apply the fitted scale.
  useEffect(() => {
    if (!isMeasuring) return;
    let innerRaf: number;
    const outerRaf = requestAnimationFrame(() => {
      innerRaf = requestAnimationFrame(() => {
        recalculate();
        setIsMeasuring(false);
      });
    });
    return () => {
      cancelAnimationFrame(outerRaf);
      cancelAnimationFrame(innerRaf);
    };
  }, [isMeasuring, data, recalculate]);

  // New data and hiding finished matches both change the bracket's size.
  useEffect(() => {
    if (isMeasuring) return;
    const rafId = requestAnimationFrame(() => recalculate());
    return () => cancelAnimationFrame(rafId);
  }, [data, hideFinished, isMeasuring, recalculate]);

  const scale = isMeasuring ? 1 : isAutoScale ? autoScale : manualScale;

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background">
      <PresentationOverlay
        stageName={data.bracket.stage.name}
        scale={scale}
        isAutoScale={isAutoScale}
        onToggleAutoScale={() => setIsAutoScale((prev) => !prev)}
        onRefresh={onRefresh}
        onExit={onExit}
        hideFinished={hideFinished}
        onToggleHideFinished={onToggleHideFinished}
        isRefreshing={isRefreshing}
        accessCode={railSignup ? undefined : accessCode}
        showSecondChance={showSecondChance}
        onToggleSecondChance={signup ? toggleSecondChance : undefined}
      />
      <div className="flex min-h-0 w-full flex-1">
        <div
          ref={containerRef}
          className="min-w-0 flex-1 overflow-hidden flex items-center justify-center"
        >
          <div
            ref={contentRef}
            style={{
              transform: `scale(${scale})`,
              transformOrigin: 'center center',
              visibility: isMeasuring ? 'hidden' : 'visible',
            }}
          >
            <BracketView
              data={data}
              eventStatus={data.eventStatus}
              onMatchClick={onMatchClick}
              readOnly={readOnly}
              compact
              hideFinished={hideFinished}
            />
          </div>
        </div>
        {railSignup && <SecondChanceRail signup={railSignup} accessCode={accessCode} />}
      </div>
      <PresentationLegend />
    </div>
  );
}
