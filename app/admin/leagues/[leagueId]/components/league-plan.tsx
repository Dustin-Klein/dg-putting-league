'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { CalendarClock, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { CoverageRefusal, OwnerCoverage } from '@/lib/types/billing';
import { describeRefusal } from '@/lib/utils/coverage';
import { formatShortDate } from '@/lib/utils/date-utils';
import { laterNights, localToday, usePlan } from '../../components/owner-plan';

const PLAN_URL = '/admin/leagues#plan';

function Notice({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3"
    >
      <CalendarClock className="size-5 flex-none self-start text-warning" aria-hidden="true" />
      <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1 text-sm leading-[1.45]">
        <span className="font-semibold">{title}</span>
        <span className="text-muted-foreground">{detail}</span>
      </div>
      {action}
    </div>
  );
}

/** For admins who don't own the league. */
export function OwnerPlanNeededNotice({ missingOwner }: { missingOwner: boolean }) {
  if (missingOwner) return <Notice title="This league has no owner." detail="Ask a site admin to assign an owner before creating new nights." />;
  return <Notice title="You can’t add new nights to this league right now." detail="The league owner’s plan doesn’t cover any more. Ask them to update it." />;
}

export function PlanNotice({ coverage }: { coverage: OwnerCoverage }) {
  const plan = usePlan(coverage);
  const { kind, paidState, coveredThrough, freeNightsLeft } = plan;
  if (paidState === 'renewing') return null;
  const limited = coveredThrough !== null && (paidState === 'overdue' || plan.endsSoon || freeNightsLeft === 0);
  if (kind !== 'none' && !limited) return null;

  let title = 'This league can’t create new nights right now';
  let detail = 'Your 2 free nights are used. Nights already created aren’t affected.';
  if (coveredThrough) {
    const date = formatShortDate(coveredThrough);
    title = kind === 'paid' ? `Your paid plan covers nights through ${date}` : `Complimentary coverage runs through ${date}`;
    detail = laterNights(freeNightsLeft);
    if (paidState === 'overdue') {
      title = 'Your payment is overdue';
      detail = `Your plan still covers nights through ${date}. ${detail}`;
    }
  }
  return (
    <Notice
      title={title}
      detail={detail}
      action={<Button variant="outline" className="max-sm:ml-9" asChild><Link href={PLAN_URL}>View your plan</Link></Button>}
    />
  );
}

export function CoverageRefusalMessage({ refusal, ownsPlan }: {
  refusal: CoverageRefusal;
  ownsPlan: boolean;
}) {
  // The server allows a day of slack, so the last covered date can already be past here.
  const latest = refusal.latestDate && refusal.latestDate >= localToday() ? refusal.latestDate : null;
  if (refusal.reason === 'no_owner') return 'Ask a site admin to assign an owner before creating new nights.';
  if (!ownsPlan) return describeRefusal(latest);
  return (
    <>
      {latest
        ? `Your plan covers nights through ${formatShortDate(latest)} for now. Choose an earlier date.`
        : 'You have no free nights left. You need coverage to create another night in any league you own.'}{' '}
      <Link
        href={PLAN_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-semibold text-info hover:underline"
      >
        See your plan
        <ExternalLink className="size-3.5" aria-hidden="true" />
        <span className="sr-only">(opens in a new tab)</span>
      </Link>
    </>
  );
}
