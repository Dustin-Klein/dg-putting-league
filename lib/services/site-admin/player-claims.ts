import 'server-only';
import type { Tx } from '@/lib/db/tx';
import { ConflictError } from '@/lib/errors';
import {
  deleteClaim, deleteReport, dismissReport, findQueuedReport, insertClaim, isAccountAvailable,
  listQueuedReports, listSitePlayerClaims, lockPlayerClaims,
} from '@/lib/repositories/player-claim-repository.db';
import { appendSiteAudit } from '@/lib/repositories/site-admin-repository.db';
import type {
  PlayerLinkRemoval, SitePlayerClaim, SitePlayerReport, SiteReportDecision,
} from '@/lib/types/player-claim';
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

export function resolveSitePlayerReport(reportId: string, { decision, claimId, reason }: SiteReportDecision) {
  return siteWrite(async (tx, actorId) => {
    await lockPlayerClaims(tx);
    const report = await findQueuedReport(tx, reportId, claimId);
    if (!report) throw reportChanged();
    const entry = {
      actorId, targetId: report.playerId, targetLabel: '#' + report.playerNumber, changedFields: [],
    };
    if (decision === 'move') {
      const holderId = await moveLink(tx, { reportId, claimId, ...report });
      await appendSiteAudit(tx, { ...entry, subjectId: holderId, action: 'remove_player_link', reason: 'moved' });
      await appendSiteAudit(tx, { ...entry, subjectId: report.reporterId, action: 'assign_player_link', reason });
    } else {
      if (!await dismissReport(tx, reportId)) throw reportChanged();
      await appendSiteAudit(tx, { ...entry, subjectId: report.reporterId, action: 'dismiss_player_report', reason });
    }
    return { success: true };
  });
}

const reportChanged = () => new ConflictError('The report or the link has changed.');
const reporterUnavailable = () => new ConflictError('The reporting account is no longer available.');

/**
 * Account deletion skips the claims lock: it takes the account row, then its link and report.
 * So the insert, which waits for the reporter's account row, must come before the report is
 * touched; the other way round deadlocks. Returns the old holder.
 */
async function moveLink(
  tx: Tx, { reportId, claimId, reporterId, playerId }: Record<'reportId' | 'claimId' | 'reporterId' | 'playerId', string>
) {
  const old = await deleteClaim(tx, claimId);
  if (!old) throw reportChanged();
  try {
    await insertClaim(tx, reporterId, playerId);
  } catch (error) {
    const cause = ((error as Error)?.cause ?? error) as { code?: string; constraint_name?: string };
    if (cause.code === '23503' && cause.constraint_name === 'player_claims_user_id_fkey') throw reporterUnavailable();
    throw error;
  }
  // Checked after the insert, which may have waited for a change to the account.
  if (!await isAccountAvailable(tx, reporterId)) throw reporterUnavailable();
  if (!await deleteReport(tx, reportId)) throw reportChanged();
  return old.userId;
}
