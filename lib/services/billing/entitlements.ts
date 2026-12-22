import 'server-only';
import { lockLeagueOwner, lockOwnerPlan, type Executor, type Tx } from '@/lib/db/tx';
import { ConflictError } from '@/lib/errors';
import { countUsedFreeNights, getOwnerComp, recordFreeNight } from '@/lib/repositories/billing-repository.db';
import { getLeagueOwnerId } from '@/lib/repositories/league-repository.db';
import type { CoverageRefusal, CoverageState } from '@/lib/types/billing';
import { decideCoverage, describeRefusal } from '@/lib/utils/coverage';

export const billingEnforced = () => process.env.BILLING_ENFORCED === 'true';

export async function readCoverage(ex: Executor, ownerId: string): Promise<CoverageState> {
  return { comp: await getOwnerComp(ex, ownerId), used: await countUsedFreeNights(ex, ownerId) };
}

export async function coverNewNightTx(tx: Tx, event: { id: string; league_id: string; event_date: string }) {
  if (!billingEnforced()) return;
  await lockLeagueOwner(tx, event.league_id);
  const ownerId = await getLeagueOwnerId(tx, event.league_id);
  if (!ownerId) {
    throw new ConflictError('A site admin must assign a league owner before you can create new nights.', {
      code: 'coverage_required', reason: 'no_owner', latestDate: null,
    } satisfies CoverageRefusal);
  }
  await lockOwnerPlan(tx, ownerId);
  const decision = decideCoverage(await readCoverage(tx, ownerId), event.event_date, new Date());
  if (decision.kind === 'denied') {
    throw new ConflictError(describeRefusal(decision.latestDate), {
      code: 'coverage_required', reason: decision.reason, latestDate: decision.latestDate,
    } satisfies CoverageRefusal);
  }
  if (decision.kind === 'free') await recordFreeNight(tx, ownerId, event.id);
}
