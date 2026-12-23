'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import { ContactEmail } from '@/components/legal-page';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { LeaguePlan, OwnerCoverage, OwnerPlan } from '@/lib/types/billing';
import { describePlan } from '@/lib/utils/coverage';
import { formatForDatabase, formatShortDate } from '@/lib/utils/date-utils';
import { hasOpenSubscription, OwnerSubscription } from './owner-subscription';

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
    ? `Later nights use your free nights (${left} left). Every new night in your leagues counts toward them too.`
    : 'Later nights can’t be created, because you have no free nights left.';

const countingText = (left: number) =>
  left > 0
    ? `New nights count toward your 2 free ones (${left} left). Once your paid or complimentary time runs out, you can only use those left.`
    : 'You have no free nights left. Once your paid or complimentary time runs out, you can’t create more.';

function planTitle({ kind, paidState, coveredThrough, freeNightsLeft }: LeaguePlan) {
  if (paidState === 'renewing') return 'Paid plan';
  if (paidState === 'overdue') return 'Payment overdue';
  if (kind === 'none') return 'No free nights left';
  if (kind === 'free') return `${freeNightsLeft} free night${freeNightsLeft === 1 ? '' : 's'} left`;
  if (!coveredThrough) return 'Complimentary';
  return `${kind === 'paid' ? 'Paid' : 'Complimentary'} through ${formatShortDate(coveredThrough)}`;
}

export function OwnerPlanCard({ owner }: { owner: OwnerPlan }) {
  const { enforced, ownsLeague } = owner;
  const plan = usePlan(owner);
  const { kind, paidState, coveredThrough, freeNightsLeft } = plan;
  const openEnded = kind === 'complimentary' && !coveredThrough;
  const canAsk = !openEnded && !owner.canSubscribe && !hasOpenSubscription(owner);
  const card = useRef<HTMLDivElement>(null);
  const params = useSearchParams();
  // Kept in state, because the effect below removes it from the URL.
  const [returned] = useState(() => (['checkout', 'portal'] as const).find(from => params.get(from) === 'done'));

  useEffect(() => {
    const url = new URL(window.location.href);
    if (returned) url.searchParams.delete(returned);
    if (url.hash === '#plan') {
      // Next.js gives up on the hash when loading.tsx renders before this card.
      card.current?.scrollIntoView();
      card.current?.focus({ preventScroll: true });
      url.hash = '';
    } else if (!returned) return;
    // Left in the URL, the hash would override the restored position on Back. Next.js adds its own state to null.
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }, [returned]);

  return (
    <Card ref={card} id="plan" role="region" tabIndex={-1} aria-labelledby="your-plan-heading" className="scroll-mt-4">
      <CardHeader>
        <CardTitle id="your-plan-heading" role="heading" aria-level={2}>Your plan</CardTitle>
      </CardHeader>
      <CardContent className="flex max-w-[640px] flex-col gap-3 text-sm leading-relaxed">
        {enforced
          ? <p className="text-base font-semibold">{planTitle(plan)}</p>
          : <p>Nights aren’t limited right now, so you don’t need a subscription.</p>}
        {enforced && !ownsLeague && <p>You don’t own a league right now, so your plan isn’t covering any.</p>}
        {enforced && ownsLeague && (
          <>
            {openEnded && <p>You can create as many nights as you need in every league you own. Your coverage has no end date. If it’s ever removed, nights created now in your leagues will count toward your 2 free nights.</p>}
            {coveredThrough && (
              <p>
                Nights dated {formatShortDate(coveredThrough)} or earlier are {paidState === 'overdue' && 'still '}covered in every league you own.{' '}
                {paidState === 'renewing'
                  ? `While your subscription renews, you can create nights up to 31 days past each paid period. ${countingText(freeNightsLeft)}`
                  : laterNights(freeNightsLeft)}
              </p>
            )}
            {kind === 'free' && <p>Each new night uses one. Free nights are shared across all leagues you own. A second chance on the same date is included.</p>}
            {kind === 'none' && <p>Your first 2 nights are free. Every night counts toward them, even on coverage or a paid plan. You need coverage to create another night in any league you own. A second chance on the same date is still included.</p>}
            {!openEnded && (
              <p className="text-muted-foreground">
                Nights already created aren’t affected. You can still run, score and finish them.
              </p>
            )}
          </>
        )}
        <OwnerSubscription owner={owner} plan={plan} returned={returned} />
        {canAsk && (
          <p>
            To ask about coverage for more nights, email <ContactEmail />.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
