import 'server-only';
import { ConflictError } from '@/lib/errors';
import { deleteApprovedClaim, listSitePlayerClaims, lockPlayerClaims } from '@/lib/repositories/player-claim-repository.db';
import { appendSiteAudit } from '@/lib/repositories/site-admin-repository.db';
import type { PlayerLinkRemoval } from '@/lib/types/player-claim';
import { siteRead, siteWrite } from './transaction';

export function getSitePlayerClaims() {
  return siteRead(async tx => ({ claims: await listSitePlayerClaims(tx) }));
}

export function removeSitePlayerLink(claimId: string, { reason }: PlayerLinkRemoval) {
  return siteWrite(async (tx, actorId) => {
    await lockPlayerClaims(tx);
    const claim = await deleteApprovedClaim(tx, claimId);
    if (!claim) throw new ConflictError('The link has changed.');
    await appendSiteAudit(tx, {
      actorId, targetId: claim.playerId, subjectId: claim.userId, targetLabel: '#' + claim.playerNumber,
      action: 'remove_player_link', reason, changedFields: [],
    });
    return { success: true };
  });
}
