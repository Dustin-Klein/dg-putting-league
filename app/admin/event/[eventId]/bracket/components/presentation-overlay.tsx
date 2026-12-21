'use client';

import { useState, useSyncExternalStore } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Button } from '@/components/ui/button';
import { X, RefreshCw, Maximize, Minimize, Eye, EyeOff } from 'lucide-react';
import { BracketLegend } from './bracket-legend';

const noopSubscribe = () => () => {};

interface PresentationOverlayProps {
  stageName: string;
  scale: number;
  isAutoScale: boolean;
  onToggleAutoScale: () => void;
  onRefresh: () => void;
  onExit: () => void;
  isRefreshing?: boolean;
  accessCode?: string;
  hideFinished: boolean;
  onToggleHideFinished: () => void;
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
}: PresentationOverlayProps) {
  const [isVisible, setIsVisible] = useState(false);
  const origin = useSyncExternalStore(noopSubscribe, () => window.location.origin, () => null);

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
          <div className="flex items-center justify-between px-4 py-2">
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
          {/* Scoreboard panel: dark in both themes so it reads from across the room. */}
          <div className="dark bg-board text-foreground flex items-center gap-4 rounded-[18px] border px-5 py-4">
            {origin && (
              <div className="rounded-lg bg-white p-1.5" title="Scan to keep score">
                <QRCodeSVG
                  value={`${origin}/score?code=${encodeURIComponent(accessCode)}`}
                  size={112}
                  marginSize={1}
                  aria-label="Scan to keep score"
                  role="img"
                />
              </div>
            )}
            <div>
              <p className="text-xs font-bold tracking-[0.08em] text-muted-foreground uppercase">Submit scores at</p>
              {origin && (
                // Fits dg-putting-league.vercel.app/score on one line; longer preview hosts wrap.
                <p className="max-w-[35ch] font-mono font-semibold text-base wrap-anywhere">
                  {new URL(origin).host}/score
                </p>
              )}
              <p className="mt-2 text-xs font-bold tracking-[0.08em] text-muted-foreground uppercase">Access Code</p>
              <p className="font-score text-4xl leading-none font-bold tracking-[0.12em]">{accessCode}</p>
            </div>
          </div>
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
