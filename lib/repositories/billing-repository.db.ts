import 'server-only';
import { eq, sql } from 'drizzle-orm';
import { owner_comps } from '@/lib/db/schema';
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
