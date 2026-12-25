'use client';

import { useSyncExternalStore } from 'react';
import { QRCodeSVG } from 'qrcode.react';

const noopSubscribe = () => () => {};

interface ScorePanelProps {
  accessCode: string;
  /** Fills the second chance rail and scales with its font size. */
  docked?: boolean;
}

/** Sized in `em`. Dark in both themes so it reads from across the room. */
export function ScorePanel({ accessCode, docked = false }: ScorePanelProps) {
  const origin = useSyncExternalStore(noopSubscribe, () => window.location.origin, () => null);

  return (
    <div
      className={`dark bg-board text-foreground flex items-center gap-[1em] rounded-[1.125em] border px-[1.25em] py-[1em] ${docked ? 'shrink-0' : 'text-base'}`}
    >
      {origin && (
        <div className="shrink-0 rounded-[0.625em] bg-white p-[0.375em]" title="Scan to keep score">
          <QRCodeSVG
            value={`${origin}/score?code=${encodeURIComponent(accessCode)}`}
            size={112}
            marginSize={1}
            aria-label="Scan to keep score"
            role="img"
            className="size-[7em]"
          />
        </div>
      )}
      <div className="min-w-0">
        <p className="text-[0.75em]/[1.3334] font-bold tracking-[0.08em] text-muted-foreground uppercase">Submit scores at</p>
        {origin && (
          // Fits dg-putting-league.vercel.app/score on one line; longer preview hosts wrap.
          <p className={`max-w-[35ch] font-mono font-semibold wrap-anywhere ${docked ? 'text-[0.9375em]/[1.35]' : ''}`}>
            {new URL(origin).host}
            {docked && <wbr />}
            /score
          </p>
        )}
        <div className="mt-[0.5em]">
          <p className="text-[0.75em]/[1.3334] font-bold tracking-[0.08em] text-muted-foreground uppercase">Access Code</p>
        </div>
        <p className="font-score text-[2.25em] leading-none font-bold tracking-[0.12em] wrap-anywhere">{accessCode}</p>
      </div>
    </div>
  );
}
