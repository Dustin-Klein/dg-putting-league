import 'server-only';
import { ConflictError } from '@/lib/errors';
import {
  deleteApprovedClaim, listSitePlayerClaims, lockPlayerClaims, updatePendingClaim,
} from '@/lib/repositories/player-claim-repository.db';
import { appendSiteAudit } from '@/lib/repositories/site-admin-repository.db';
import type { PlayerClaimDecision, PlayerLinkRemoval } from '@/lib/types/player-claim';
import { siteRead, siteWrite } from './transaction';

export function getSitePlayerClaims() {
  return siteRead(async tx => ({ claims: await listSitePlayerClaims(tx) }));
}

export function changeSitePlayerClaim(id: string, input: PlayerClaimDecision | ({ decision: 'remove' } & PlayerLinkRemoval)) {
  return siteWrite(async (tx, actorId) => {
    await lockPlayerClaims(tx);
    const { decision, reason } = input;
    let claim;
    try {
      claim = decision === 'remove' ? await deleteApprovedClaim(tx, id)
        : await updatePendingClaim(tx, id, decision === 'approve' ? 'approved' : 'rejected');
    } catch (error) {
      const cause = ((error as Error)?.cause ?? error) as { code?: string; constraint_name?: string };
      if (cause.code === '23505' && cause.constraint_name === 'player_claims_approved_player_idx') {
        throw new ConflictError('This player is already linked to another account. Remove that link first.');
      }
      throw error;
    }
    if (!claim) throw new ConflictError(decision === 'approve'
      ? 'The request changed or the account is unavailable.' : 'The request or link has changed.');
    await appendSiteAudit(tx, {
      actorId, targetId: claim.playerId, subjectId: claim.userId, targetLabel: '#' + claim.playerNumber,
      action: decision === 'remove' ? 'remove_player_link'
        : decision === 'approve' ? 'approve_player_claim' : 'reject_player_claim',
      reason, changedFields: [],
    });
    return { success: true };
  });
}
