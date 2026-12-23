import 'server-only';
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { owner_comps, owner_nights } from '@/lib/db/schema';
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
