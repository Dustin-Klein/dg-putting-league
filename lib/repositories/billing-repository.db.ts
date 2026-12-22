import 'server-only';
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { owner_comps, owner_free_nights } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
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

export async function countUsedFreeNights(ex: Executor, ownerId: string) {
  const [row] = await ex.select({ used: count() }).from(owner_free_nights)
    .where(and(eq(owner_free_nights.owner_id, ownerId), isNull(owner_free_nights.released_at)));
  return row.used;
}

export async function recordFreeNight(ex: Executor, ownerId: string, eventId: string) {
  await ex.insert(owner_free_nights).values({ owner_id: ownerId, event_id: eventId });
}

export async function setFreeNightsReleased(ex: Executor, eventIds: string[], released: boolean) {
  if (!eventIds.length) return;
  await ex.update(owner_free_nights).set({ released_at: released ? sql`clock_timestamp()` : null })
    .where(inArray(owner_free_nights.event_id, eventIds));
}
