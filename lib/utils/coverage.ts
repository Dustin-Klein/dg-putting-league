import type { CoverageState, LeaguePlan } from '@/lib/types/billing';
import { formatShortDate } from '@/lib/utils/date-utils';

export const FREE_NIGHT_LIMIT = 2;

const utcDate = (now: Date, days: number) => new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);

/** What an owner's subscriptions cover on the current UTC date. The result can already be over. */
export function paidCoverage(
  rows: { status: string; cancels: boolean; paid_through: string | null }[], now: Date
): CoverageState['paid'] {
  // A local evening can already be tomorrow in UTC.
  const yesterday = utcDate(now, -1);
  let latest: CoverageState['paid'] = null;
  for (const { status, cancels, paid_through } of rows) {
    if (!paid_through) continue;
    const plusDays = (days: number) => utcDate(new Date(paid_through), days);
    const inGrace = yesterday <= plusDays(7);
    const paid: NonNullable<CoverageState['paid']> =
      inGrace && status === 'active' && !cancels ? { through: plusDays(31), state: 'renewing' }
      : inGrace && status === 'past_due' ? { through: plusDays(7), state: 'overdue' }
      : { through: paid_through, state: 'ending' };
    if (!latest || paid.through > latest.through || (paid.through === latest.through && paid.state === 'renewing')) {
      latest = paid;
    }
  }
  return latest;
}

type Coverage = { through: string | null };

const reaches = <T extends Coverage>(coverage: T | null, date: string): coverage is T =>
  coverage !== null && (coverage.through === null || coverage.through >= date);

const latestDate = (...coverages: (Coverage | null)[]) =>
  coverages.map(coverage => coverage?.through ?? '').sort().at(-1) || null;

/** Yesterday in UTC still counts, because it can still be today somewhere. */
export function isCoverageCurrent(coverage: Coverage, now: Date) {
  return reaches(coverage, utcDate(now, -1));
}

export function decideCoverage(state: CoverageState, eventDate: string, now: Date) {
  const comp = state.comp && isCoverageCurrent(state.comp, now) ? state.comp : null;
  const paid = state.paid && isCoverageCurrent(state.paid, now) ? state.paid : null;
  if (reaches(comp, eventDate)) return { kind: 'complimentary' } as const;
  if (reaches(paid, eventDate)) return { kind: 'paid' } as const;
  if (state.used < FREE_NIGHT_LIMIT) return { kind: 'free' } as const;
  return {
    kind: 'denied',
    reason: comp || paid ? 'date_out_of_range' : 'plan_needed',
    latestDate: latestDate(comp, paid),
  } as const;
}

/** Whether no date can be covered. Yesterday in UTC is the earliest date that can still be today somewhere. */
export function isPlanNeeded(state: CoverageState, now: Date) {
  return decideCoverage(state, utcDate(now, -1), now).kind === 'denied';
}

/** Any league admin may read this, so it says nothing about the owner's coverage type or free nights. */
export function describeRefusal(latestDate: string | null) {
  return latestDate
    ? `New nights here are covered through ${formatShortDate(latestDate)}. Choose an earlier date.`
    : 'You can’t add this night. The league owner’s plan doesn’t cover it. Ask them to update it.';
}

/** `today` is the organizer's local date, the earliest one they can pick. No later date is easier to cover. */
export function describePlan(state: CoverageState, today: string): LeaguePlan {
  const comp = reaches(state.comp, today) ? state.comp : null;
  const paid = reaches(state.paid, today) ? state.paid : null;
  const openEnded = comp?.through === null;
  const showsPaid = paid && !openEnded
    && (paid.state === 'renewing' || !comp?.through || paid.through > comp.through);
  const coveredThrough = openEnded ? null : latestDate(comp, paid);
  const freeNightsLeft = Math.max(0, FREE_NIGHT_LIMIT - state.used);
  return {
    kind: showsPaid ? 'paid' : comp ? 'complimentary' : freeNightsLeft > 0 ? 'free' : 'none',
    paidState: showsPaid ? paid.state : null,
    coveredThrough,
    endsSoon: coveredThrough !== null && coveredThrough <= utcDate(new Date(today), 14),
    freeNightsLeft,
  };
}
