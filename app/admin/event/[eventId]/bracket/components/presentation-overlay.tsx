'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { X, RefreshCw, Maximize, Minimize, Eye, EyeOff, RotateCcw } from 'lucide-react';
import { BracketLegend } from './bracket-legend';
import { ScorePanel } from './score-panel';

interface PresentationOverlayProps {
  stageName: string;
  scale: number;
  isAutoScale: boolean;
  onToggleAutoScale: () => void;
  onRefresh: () => void;
  onExit: () => void;
  isRefreshing?: boolean;
  /** Shows the score panel in the top right corner. */
  accessCode?: string;
  hideFinished: boolean;
  onToggleHideFinished: () => void;
  showSecondChance?: boolean;
  /** Leave out when there is no second chance to show. */
  onToggleSecondChance?: () => void;
}

export function PresentationOverlay({
  stageName,
  scale,
  isAutoScale,
  onToggleAutoScale,
  onRefresh,
  onExit,
  isRefreshing = false,
  accessCode,
  hideFinished,
  onToggleHideFinished,
  showSecondChance = false,
  onToggleSecondChance,
}: PresentationOverlayProps) {
  const [isVisible, setIsVisible] = useState(false);

  return (
    <>
      {/* Hover detection zone at top of screen */}
      <div
        className="fixed top-0 left-0 right-0 h-16 z-50"
        onMouseEnter={() => setIsVisible(true)}
        onMouseLeave={() => setIsVisible(false)}
      >
        {/* Overlay toolbar */}
        <div
          className={`
            absolute top-0 left-0 right-0
            bg-background/95 backdrop-blur-xs border-b
            transition-transform duration-200 ease-in-out
            ${isVisible ? 'translate-y-0' : '-translate-y-full'}
          `}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-4 px-4 py-2">
            {/* Stage name and scale */}
            <div className="flex items-center gap-4">
              <span className="font-semibold text-lg">{stageName}</span>
              <span className="text-sm text-muted-foreground bg-muted px-2 py-1 rounded">
                {Math.round(scale * 100)}%
                {isAutoScale && ' (auto)'}
              </span>
            </div>

            {/* Controls */}
            <div className="flex items-center gap-2">
              {onToggleSecondChance && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onToggleSecondChance}
                  aria-pressed={showSecondChance}
                  className="bg-info/10 text-info hover:bg-info/20 hover:text-info"
                >
                  <RotateCcw className="h-4 w-4 mr-2" />
                  {showSecondChance ? 'Hide second chance' : 'Show second chance'}
                </Button>
              )}

              <Button variant="ghost" size="sm" onClick={onToggleHideFinished} aria-pressed={hideFinished}>
                {hideFinished ? <EyeOff className="h-4 w-4 mr-2" /> : <Eye className="h-4 w-4 mr-2" />}
                {hideFinished ? 'Show finished' : 'Hide finished'}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                onClick={onToggleAutoScale}
                title={isAutoScale ? 'Switch to manual zoom' : 'Switch to auto-fit'}
              >
                {isAutoScale ? (
                  <Minimize className="h-4 w-4 mr-2" />
                ) : (
                  <Maximize className="h-4 w-4 mr-2" />
                )}
                {isAutoScale ? 'Manual' : 'Auto-fit'}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                onClick={onRefresh}
                disabled={isRefreshing}
              >
                <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
                Refresh
              </Button>

              <Button
                variant="ghost"
                size="icon"
                onClick={onExit}
                className="h-8 w-8"
                title="Exit presentation mode (Esc)"
                aria-label="Exit presentation mode"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Score entry info in top right */}
      {accessCode && (
        <div className="fixed top-4 right-4 z-40 text-right">
          <ScorePanel accessCode={accessCode} />
        </div>
      )}

      {/* Always visible exit hint in corner */}
      <div className="fixed bottom-2 right-4 z-50">
        <Button
          variant="secondary"
          size="sm"
          onClick={onExit}
          className="opacity-50 hover:opacity-100 transition-opacity"
        >
          <X className="h-4 w-4 mr-2" />
          Exit (Esc)
        </Button>
      </div>
    </>
  );
}

/** Rendered in flow below the bracket (not overlaid) so the auto-fit leaves room for it. */
export function PresentationLegend() {
  return (
    <div className="shrink-0 px-4 pb-2">
      {/* Leaves room for the fixed Exit button in the bottom-right corner. */}
      <div className="dark bg-board text-foreground w-fit max-w-[calc(100vw-10rem)] rounded-xl border px-3 py-1.5">
        <BracketLegend showAdminEdits={false} />
      </div>
    </div>
  );
}
