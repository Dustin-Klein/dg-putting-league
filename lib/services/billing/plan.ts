import 'server-only';
import { getLeagueOwnerId, ownsAnyLeague } from '@/lib/repositories/league-repository.db';
import { authorizeAuthenticated, authorizeLeagueAdmin } from '@/lib/services/auth';
import type { LeaguePlanAccess, OwnerCoverage } from '@/lib/types/billing';
import { isPlanNeeded } from '@/lib/utils/coverage';
import { billingEnforced, readCoverage } from './entitlements';

const utcDate = (now: Date) => now.toISOString().slice(0, 10);

/** The caller's own coverage. Null while limits are off or when they own no league. */
export async function getOwnerPlan(): Promise<OwnerCoverage | null> {
  if (!billingEnforced()) return null;
  const { pg, user } = await authorizeAuthenticated();
  if (!await ownsAnyLeague(pg, user.id)) return null;
  const now = new Date();
  return { ...await readCoverage(pg, user.id, now), utcToday: utcDate(now) };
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
