import 'server-only';
import { ConflictError } from '@/lib/errors';
import {
  deleteClaim, listQueuedReports, listSitePlayerClaims, lockPlayerClaims,
} from '@/lib/repositories/player-claim-repository.db';
import { appendSiteAudit } from '@/lib/repositories/site-admin-repository.db';
import type { PlayerLinkRemoval, SitePlayerClaim, SitePlayerReport } from '@/lib/types/player-claim';
import { siteRead, siteWrite } from './transaction';

export function getSitePlayerClaims(): Promise<{ claims: SitePlayerClaim[]; reports: SitePlayerReport[] }> {
  return siteRead(async tx => {
    const claims = await listSitePlayerClaims(tx);
    const byId = new Map(claims.map(claim => [claim.id, claim]));
    const reports = await listQueuedReports(tx);
    return {
      claims,
      // siteRead reads one snapshot, so every queued report's claim is in the list.
      reports: reports.map(({ claimId, ...report }) => ({ ...report, claim: byId.get(claimId)! })),
    };
  });
}

export function removeSitePlayerLink(claimId: string, { reason }: PlayerLinkRemoval) {
  return siteWrite(async (tx, actorId) => {
    await lockPlayerClaims(tx);
    const claim = await deleteClaim(tx, claimId);
    if (!claim) throw new ConflictError('The link has changed.');
    await appendSiteAudit(tx, {
      actorId, targetId: claim.playerId, subjectId: claim.userId, targetLabel: '#' + claim.playerNumber,
      action: 'remove_player_link', reason, changedFields: [],
    });
    return { success: true };
  });
}
