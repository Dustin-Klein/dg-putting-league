import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';

/** Ignores taps on buttons that just appeared, so a double tap can't press what replaced its target. */
export function TapGuard({ children }: { children: ReactNode }) {
  const shownAt = useRef(Infinity);
  useEffect(() => {
    shownAt.current = performance.now();
  }, []);
  function guard(event: MouseEvent) {
    // Keyboard and assistive activation has detail 0 and can't be a stray tap.
    if (event.detail === 0 || performance.now() - shownAt.current >= 500) return;
    event.preventDefault();
    event.stopPropagation();
  }
  return <div className="space-y-4" onClickCapture={guard}>{children}</div>;
}
