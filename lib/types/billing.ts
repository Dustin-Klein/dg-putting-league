import type { SiteLeagueCoverage } from './site-admin';

export type NightCoverage = 'free' | 'complimentary' | 'paid';

export interface CoverageState {
  comp: SiteLeagueCoverage | null;
  /** Resolved from the owner's subscriptions. `through` is the latest event date they cover. */
  paid: { through: string; state: 'renewing' | 'overdue' | 'ending' } | null;
  /** Unreleased nights across all coverage types. */
  used: number;
}

/** What the browser needs to describe a plan on the organizer's own date. */
export interface OwnerCoverage extends CoverageState {
  /** The server's UTC date, used until the browser's date is known. */
  utcToday: string;
}

/** Where the owner's latest subscription stands. Only `ended` means that none is open. */
export type BillingState = 'problem' | 'checkout' | 'processing' | 'overdue' | 'ending' | 'renewing' | 'ended';

/** Formatted for display, for example "$5.00" and "month". */
export interface PlanPrice {
  amount: string;
  interval: string;
}

/** The viewer's own plan on Manage leagues. */
export interface OwnerPlan extends OwnerCoverage {
  enforced: boolean;
  ownsLeague: boolean;
  billing: BillingState | null;
  canSubscribe: boolean;
  /** Set only when Subscribe would start a new Checkout and Stripe could be read. */
  price: PlanPrice | null;
}

/** What a league admin may know about the plan behind the league's new nights. */
export interface LeaguePlanAccess {
  /** Set when no night can be created on any date. */
  blocked: 'no_owner' | 'plan' | null;
  /** Null unless the viewer owns the league. */
  own: OwnerCoverage | null;
}

export interface LeaguePlan {
  /** What covers a night dated today. With `none`, no night can be created. */
  kind: 'complimentary' | 'paid' | 'free' | 'none';
  /** Set only for `paid`. */
  paidState: NonNullable<CoverageState['paid']>['state'] | null;
  /** Latest covered event date from either source, null for no end date or no coverage. */
  coveredThrough: string | null;
  endsSoon: boolean;
  freeNightsLeft: number;
}

/** `details` of the 409 for a new night that the league owner’s plan doesn’t cover. */
export interface CoverageRefusal {
  code: 'coverage_required';
  reason: 'no_owner' | 'plan_needed' | 'date_out_of_range';
  /** Set only for `date_out_of_range`, so a past plan is never revealed. */
  latestDate: string | null;
}
