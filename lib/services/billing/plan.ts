import 'server-only';
import { listOwnerSubscriptions, type OwnerSubscription } from '@/lib/repositories/billing-repository.db';
import { getLeagueOwnerId, ownsAnyLeague } from '@/lib/repositories/league-repository.db';
import { authorizeAuthenticated, authorizeLeagueAdmin } from '@/lib/services/auth';
import type { BillingState, LeaguePlanAccess, OwnerPlan } from '@/lib/types/billing';
import { isPlanNeeded } from '@/lib/utils/coverage';
import { billingEnforced, readCoverage } from './entitlements';
import { readOffer } from './price';

const utcDate = (now: Date, days = 0) => new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);

type BillingRow = Pick<OwnerSubscription,
  'status' | 'cancels' | 'paid_through' | 'closed_at' | 'stripe_subscription_id'>;

export function billingState(rows: BillingRow[], now: Date): BillingState | null {
  const open = rows.find(row => !row.closed_at);
  if (!open) return rows.some(row => row.paid_through) ? 'ended' : null;
  const { status, paid_through } = open;
  if (status === 'mismatch') return 'problem';
  if (!open.stripe_subscription_id) return 'checkout';
  if (status === 'incomplete' || (status === 'active' && !paid_through)) return 'processing';
  // The same limit as `paidCoverage`: yesterday (UTC) is more than 7 days past the paid time.
  if (status === 'past_due' || (status === 'active' && paid_through! < utcDate(now, -8))) return 'overdue';
  if (open.cancels) return 'ending';
  return status === 'active' ? 'renewing' : 'problem';
}

/** The caller's own plan. Null without an open subscription, unless limits are on and they own a league. */
export async function getOwnerPlan(): Promise<OwnerPlan | null> {
  const { pg, user } = await authorizeAuthenticated();
  const enforced = billingEnforced();
  const ownsLeague = await ownsAnyLeague(pg, user.id);
  const subscriptions = await listOwnerSubscriptions(pg, user.id);
  if (!(enforced && ownsLeague) && subscriptions.every(row => row.closed_at)) return null;

  const now = new Date();
  const coverage = await readCoverage(pg, user.id, now, subscriptions);
  const billing = billingState(subscriptions, now);
  const startsCheckout = billing === null || billing === 'ended';
  const eligible = enforced && ownsLeague && coverage.comp?.through !== null && (startsCheckout || billing === 'checkout');
  // A Checkout already open may have an older price.
  const offer = eligible ? await readOffer(startsCheckout) : null;
  return {
    ...coverage, utcToday: utcDate(now), enforced, ownsLeague, billing,
    canSubscribe: offer !== null, price: offer?.price ?? null,
  };
}

/** Null while limits are off. The browser describes `own` with `describePlan`, since only it knows the local date. */
export async function getLeaguePlan(leagueId: string): Promise<LeaguePlanAccess | null> {
  const { pg, user } = await authorizeLeagueAdmin(leagueId);
  if (!billingEnforced()) return null;
  const ownerId = await getLeagueOwnerId(pg, leagueId);
  if (!ownerId) return { blocked: 'no_owner', own: null };
  const now = new Date();
  const coverage = await readCoverage(pg, ownerId, now);
  return {
    blocked: isPlanNeeded(coverage, now) ? 'plan' : null,
    own: ownerId === user.id ? { ...coverage, utcToday: utcDate(now) } : null,
  };
}
