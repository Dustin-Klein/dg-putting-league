import 'server-only';
import { and, count, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { owner_comps, owner_nights, owner_subscriptions as subscriptions } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import type { NightCoverage } from '@/lib/types/billing';
import type { SiteLeagueCoverage } from '@/lib/types/site-admin';

export async function getOwnerComp(ex: Executor, ownerId: string): Promise<SiteLeagueCoverage | null> {
  const [row] = await ex.select({ through: owner_comps.covered_through }).from(owner_comps)
    .where(eq(owner_comps.owner_id, ownerId));
  return row ?? null;
}

/** Caller holds the site lock. */
export async function saveOwnerComp(
  ex: Executor, ownerId: string, { through }: SiteLeagueCoverage, grantedBy: string
) {
  const grant = { covered_through: through, granted_by: grantedBy, granted_at: sql`clock_timestamp()` };
  await ex.insert(owner_comps).values({ owner_id: ownerId, ...grant })
    .onConflictDoUpdate({ target: owner_comps.owner_id, set: grant });
}

/** Caller holds the site lock. */
export async function deleteOwnerComp(ex: Executor, ownerId: string) {
  await ex.delete(owner_comps).where(eq(owner_comps.owner_id, ownerId));
}

export async function countOwnerNights(ex: Executor, ownerId: string) {
  const [row] = await ex.select({ used: count() }).from(owner_nights)
    .where(and(eq(owner_nights.owner_id, ownerId), isNull(owner_nights.released_at)));
  return row.used;
}

export async function recordNight(ex: Executor, ownerId: string, eventId: string, coveredBy: NightCoverage) {
  await ex.insert(owner_nights).values({ owner_id: ownerId, event_id: eventId, covered_by: coveredBy });
}

export async function setNightsReleased(ex: Executor, eventIds: string[], released: boolean) {
  if (!eventIds.length) return;
  await ex.update(owner_nights).set({ released_at: released ? sql`clock_timestamp()` : null })
    .where(inArray(owner_nights.event_id, eventIds));
}

export type OwnerSubscription = typeof subscriptions.$inferSelect;

async function findSubscription(ex: Executor, condition: SQL): Promise<OwnerSubscription | null> {
  const [row] = await ex.select().from(subscriptions).where(condition);
  return row ?? null;
}

export function findBySessionId(ex: Executor, id: string) {
  return findSubscription(ex, eq(subscriptions.stripe_session_id, id));
}

export function findBySubscriptionId(ex: Executor, id: string) {
  return findSubscription(ex, eq(subscriptions.stripe_subscription_id, id));
}

export function getOpenSubscription(ex: Executor, ownerId: string) {
  return findSubscription(ex, eq(subscriptions.open_owner_id, ownerId));
}

export function listOwnerSubscriptions(ex: Executor, ownerId: string) {
  return ex.select().from(subscriptions).where(eq(subscriptions.owner_id, ownerId))
    .orderBy(desc(subscriptions.created_at));
}

export async function insertSubscription(ex: Executor, checkout: Pick<typeof subscriptions.$inferInsert,
  'owner_id' | 'stripe_session_id' | 'stripe_price_id' | 'stripe_customer_id'>) {
  const [row] = await ex.insert(subscriptions).values(checkout).returning();
  return row;
}

export async function saveSubscription(
  ex: Executor, { stripe_session_id, version }: Pick<OwnerSubscription, 'stripe_session_id' | 'version'>,
  state: Pick<OwnerSubscription, 'stripe_customer_id' | 'stripe_subscription_id' | 'status' |
    'cancels' | 'cancel_at' | 'paid_through' | 'closed_at'>
): Promise<OwnerSubscription | null> {
  const [row] = await ex.update(subscriptions).set({
    status: state.status,
    cancels: state.cancels,
    cancel_at: state.cancel_at,
    stripe_customer_id: sql`coalesce(${subscriptions.stripe_customer_id}, ${state.stripe_customer_id})`,
    stripe_subscription_id: sql`coalesce(${subscriptions.stripe_subscription_id}, ${state.stripe_subscription_id})`,
    paid_through: sql`greatest(${subscriptions.paid_through}, ${state.paid_through})`,
    closed_at: sql`coalesce(${subscriptions.closed_at}, ${state.closed_at})`,
    version: sql`${subscriptions.version} + 1`,
  }).where(and(eq(subscriptions.stripe_session_id, stripe_session_id), eq(subscriptions.version, version))).returning();
  return row ?? null;
}
