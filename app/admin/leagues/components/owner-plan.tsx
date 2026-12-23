'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { ContactEmail } from '@/components/legal-page';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { LeaguePlan, OwnerCoverage } from '@/lib/types/billing';
import { describePlan } from '@/lib/utils/coverage';
import { formatForDatabase, formatShortDate } from '@/lib/utils/date-utils';

export const localToday = () => formatForDatabase(new Date());

// Moves an open page past local midnight.
function everyMinute(onChange: () => void) {
  const timer = setInterval(onChange, 60_000);
  return () => clearInterval(timer);
}

export function usePlan(coverage: OwnerCoverage) {
  return describePlan(coverage, useSyncExternalStore(everyMinute, localToday, () => coverage.utcToday));
}

export const laterNights = (left: number) =>
  left > 0
    ? `Later nights use your free nights (${left} left). Every night you create now counts toward them too.`
    : 'Later nights can’t be created, because you have no free nights left.';

function planTitle({ kind, coveredThrough, freeNightsLeft }: LeaguePlan) {
  if (kind === 'none') return 'No free nights left';
  if (kind === 'free') return `${freeNightsLeft} free night${freeNightsLeft === 1 ? '' : 's'} left`;
  return coveredThrough ? `Complimentary through ${formatShortDate(coveredThrough)}` : 'Complimentary';
}

export function OwnerPlanCard({ coverage }: { coverage: OwnerCoverage }) {
  const plan = usePlan(coverage);
  const { kind, coveredThrough, freeNightsLeft } = plan;
  const openEnded = kind === 'complimentary' && !coveredThrough;
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.location.hash !== '#plan') return;
    // Next.js gives up on the hash when loading.tsx renders before this card.
    card.current?.scrollIntoView();
    card.current?.focus({ preventScroll: true });
    // Left in the URL, the hash would override the restored position on Back. Next.js adds its own state to null.
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);

  return (
    <Card ref={card} id="plan" role="region" tabIndex={-1} aria-labelledby="your-plan-heading" className="scroll-mt-4">
      <CardHeader>
        <CardTitle id="your-plan-heading" role="heading" aria-level={2}>Your plan</CardTitle>
      </CardHeader>
      <CardContent className="flex max-w-[640px] flex-col gap-3 text-sm leading-relaxed">
        <p className="text-base font-semibold">{planTitle(plan)}</p>
        {openEnded && <p>You can create as many nights as you need in every league you own. Your coverage has no end date. If it’s ever removed, nights you create now will count toward your 2 free nights.</p>}
        {coveredThrough && (
          <p>
            Nights dated {formatShortDate(coveredThrough)} or earlier are covered in every league you own.{' '}
            {laterNights(freeNightsLeft)}
          </p>
        )}
        {kind === 'free' && <p>Each new night uses one. Free nights are shared across all leagues you own. A second chance on the same date is included.</p>}
        {kind === 'none' && <p>Your first 2 nights are free. Every night counts toward them, even on coverage. You need coverage to create another night in any league you own. A second chance on the same date is still included.</p>}
        {!openEnded && (
          <>
            <p className="text-muted-foreground">
              Nights already created aren’t affected. You can still run, score and finish them.
            </p>
            <p>
              To ask about coverage for more nights, email <ContactEmail />.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
