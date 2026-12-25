'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatDisplayDate } from '@/lib/utils/date-utils';
import {
  forgetScoringCode,
  readScoringSession,
  rememberScoringSession,
  type ScoringSession,
} from '@/lib/utils/scoring-session';
import { cn } from '@/lib/utils/utils';

const CHECK_FAILED = "Couldn't check the code. Check your connection and try again.";
const STORAGE_BLOCKED =
  "Your browser is blocking site data, so scoring can't open. Allow site data for this site or leave private browsing, then try again.";

/** What submitted the code: the form, Continue scoring, or a `?code=` link. */
type Source = 'form' | 'continue' | 'link';

/**
 * The event access-code entry that starts scoring (ScoreEntry.dc.html). Used on
 * /score and on the home page.
 */
export function AccessCodeForm({
  label = 'Access code',
  submitLabel = 'Enter',
  autoFocus = false,
  initialCode,
  className,
}: {
  /** Pre-filled and submitted on mount (from the presentation-mode QR code). */
  initialCode?: string;
  label?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [accessCode, setAccessCode] = useState(initialCode ?? '');
  const [remembered, setRemembered] = useState<ScoringSession | null>(null);
  const [error, setError] = useState<{ source: Source; message: string } | null>(null);
  const [pending, setPending] = useState<Source | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const autoSubmitted = useRef(false);

  const submitCode = async (code: string, source: Source) => {
    setError(null);
    setPending(source);

    try {
      const response = await fetch('/api/score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ access_code: code }),
      }).catch(() => null);
      const data = await response?.json().catch(() => null);

      if (!response?.ok || !data) {
        // Unknown code, or an event that isn't open for scoring. Other failures may pass on a retry.
        if (response?.status === 404 || response?.status === 400) forgetScoringCode(code);
        setRemembered(readScoringSession());
        setError({ source, message: data?.error || CHECK_FAILED });
        return;
      }

      rememberScoringSession({
        code,
        location: data.event?.location ?? null,
        eventDate: data.event?.event_date ?? null,
      });

      // The scoring pages read the code from storage and send the user back here without it.
      if (readScoringSession()?.code !== code) {
        setError({ source, message: STORAGE_BLOCKED });
        return;
      }

      const destination = data.mode === 'qualification' ? '/score/qualification' : '/score/matches';
      // Going back to a ?code= URL would submit it again.
      if (source === 'link') router.replace(destination);
      else router.push(destination);
    } finally {
      setPending(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitCode(accessCode, 'form');
  };

  useEffect(() => {
    // Storage is only readable after hydration.
    const session = initialCode ? null : readScoringSession();
    setRemembered(session);
    // Focusing would open the phone keyboard over Continue scoring.
    if (autoFocus && !session) inputRef.current?.focus();
  }, [autoFocus, initialCode]);

  useEffect(() => {
    // Ref guard: StrictMode runs mount effects twice.
    if (!initialCode || autoSubmitted.current) return;
    autoSubmitted.current = true;
    void submitCode(initialCode, 'link');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode]);

  const continueError = remembered && error?.source === 'continue' ? error.message : null;
  const formError = continueError ? null : error?.message;
  const eventDetails = remembered
    ? [remembered.location, remembered.eventDate && formatDisplayDate(remembered.eventDate)].filter(Boolean).join(' · ')
    : '';

  return (
    <div className={cn('flex flex-col gap-6', className)}>
      {remembered && (
        <section aria-label="Continue scoring" className="flex flex-col gap-3 border-b pb-6">
          <div className="flex flex-col gap-0.5">
            <span className="text-[15px] font-medium">Last event code</span>
            <span className="font-score text-4xl leading-tight font-bold tracking-[0.12em] break-all">{remembered.code}</span>
            {eventDetails && <span className="text-sm text-muted-foreground">{eventDetails}</span>}
          </div>
          {continueError && <p role="alert" className="text-sm text-destructive">{continueError}</p>}
          <Button
            type="button"
            className="h-14 w-full rounded-[14px] text-[17px]"
            disabled={pending !== null}
            onClick={() => void submitCode(remembered.code, 'continue')}
          >
            {pending === 'continue' ? 'Verifying...' : 'Continue scoring'}
            {pending !== 'continue' && <ArrowRight className="size-[18px]" aria-hidden="true" />}
          </Button>
        </section>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <Label htmlFor="accessCode" className="text-[15px]">
          {remembered ? 'Or enter a different code' : label}
        </Label>
        {/* Shrink the empty input rather than ::placeholder: Chromium 160+ top-aligns a smaller placeholder. */}
        <Input
          ref={inputRef}
          id="accessCode"
          type="text"
          placeholder="Enter code"
          value={accessCode}
          onChange={(e) => setAccessCode(e.target.value)}
          className="h-[72px] rounded-[14px] border-2 px-4 text-center font-score text-4xl font-bold tracking-[0.12em] md:text-4xl placeholder-shown:text-2xl! placeholder-shown:tracking-normal"
          autoComplete="off"
          aria-invalid={formError ? true : undefined}
          aria-describedby={formError ? 'accessCode-error' : undefined}
        />

        {formError && (
          <p id="accessCode-error" role="alert" className="text-sm text-destructive">{formError}</p>
        )}

        <Button
          type="submit"
          variant={remembered ? 'outline' : 'default'}
          className="h-14 w-full rounded-[14px] text-[17px]"
          disabled={!accessCode || pending !== null}
        >
          {pending === 'form' || pending === 'link' ? 'Verifying...' : submitLabel}
          {pending !== 'form' && pending !== 'link' && <ArrowRight className="size-[18px]" aria-hidden="true" />}
        </Button>
      </form>
    </div>
  );
}
