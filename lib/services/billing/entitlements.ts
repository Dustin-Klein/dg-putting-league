import 'server-only';
import { lockLeagueOwner, lockOwnerPlan, type Executor, type Tx } from '@/lib/db/tx';
import { ConflictError } from '@/lib/errors';
import {
  countOwnerNights, getOwnerComp, listOwnerSubscriptions, recordNight, type OwnerSubscription,
} from '@/lib/repositories/billing-repository.db';
import { getLeagueOwnerId } from '@/lib/repositories/league-repository.db';
import type { CoverageRefusal, CoverageState } from '@/lib/types/billing';
import { decideCoverage, describeRefusal, paidCoverage } from '@/lib/utils/coverage';

export const billingEnforced = () => process.env.BILLING_ENFORCED === 'true';

export async function readCoverage(
  ex: Executor, ownerId: string, now: Date, subscriptions?: OwnerSubscription[]
): Promise<CoverageState> {
  return {
    comp: await getOwnerComp(ex, ownerId),
    paid: paidCoverage(subscriptions ?? await listOwnerSubscriptions(ex, ownerId), now),
    used: await countOwnerNights(ex, ownerId),
  };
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
  const now = new Date();
  const decision = decideCoverage(await readCoverage(tx, ownerId, now), event.event_date, now);
  if (decision.kind === 'denied') {
    throw new ConflictError(describeRefusal(decision.latestDate), {
      code: 'coverage_required', reason: decision.reason, latestDate: decision.latestDate,
    } satisfies CoverageRefusal);
  }
  await recordNight(tx, ownerId, event.id, decision.kind);
}
