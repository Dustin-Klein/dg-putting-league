import type { CoverageState, LeaguePlan } from '@/lib/types/billing';
import type { SiteLeagueCoverage } from '@/lib/types/site-admin';
import { formatShortDate } from '@/lib/utils/date-utils';

export const FREE_NIGHT_LIMIT = 2;

const utcDate = (now: Date, days: number) => new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);

/** Yesterday in UTC still counts, because it can still be today somewhere. */
export function isCoverageCurrent({ through }: SiteLeagueCoverage, now: Date) {
  return through === null || through >= utcDate(now, -1);
}

export function decideCoverage({ comp, used }: CoverageState, eventDate: string, now: Date) {
  const active = comp && isCoverageCurrent(comp, now);
  if (active && (comp.through === null || eventDate <= comp.through)) {
    return { kind: 'complimentary' } as const;
  }
  if (used < FREE_NIGHT_LIMIT) return { kind: 'free' } as const;
  return {
    kind: 'denied',
    reason: active ? 'date_out_of_range' : 'plan_needed',
    latestDate: active ? comp.through : null,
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
  const now = new Date(today);
  const { kind } = decideCoverage(state, today, now);
  const coveredThrough = kind === 'complimentary' ? state.comp?.through ?? null : null;
  return {
    kind: kind === 'denied' ? 'none' : kind,
    coveredThrough,
    endsSoon: coveredThrough !== null && coveredThrough <= utcDate(now, 14),
    freeNightsLeft: Math.max(0, FREE_NIGHT_LIMIT - state.used),
  };
}
