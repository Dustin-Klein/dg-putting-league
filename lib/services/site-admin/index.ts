import 'server-only';
import { countPendingClaims } from '@/lib/repositories/player-claim-repository.db';
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/errors';
import {
  appendSiteAudit, deleteSiteAdmin, findSitePlayer, insertSiteAdmin,
  isSiteAdmin, listSiteAdmins, recentSiteAudit, updateSitePlayer,
} from '@/lib/repositories/site-admin-repository.db';
import { siteRead, siteWrite } from './transaction';
import type { SiteAdminChange, SiteAdminCorrection, SiteAdminDashboard } from '@/lib/types/site-admin';

export * from './oversight';
export * from './player-claims';

export function getSiteAdminDashboard(): Promise<SiteAdminDashboard> {
  return siteRead(async (tx, userId) => ({
    userId,
    pendingPlayerClaims: await countPendingClaims(tx),
    admins: await listSiteAdmins(tx),
    audit: await recentSiteAudit(tx),
  }));
}

export async function changeSiteAdmin({ action, userId, reason }: SiteAdminChange) {
  return siteWrite(async (tx, actorId) => {
    // The actor must still hold the role and can never remove themselves.
    // This also guarantees at least one member survives simultaneous revocations.
    if (actorId === userId.toLowerCase()) throw new BadRequestError('You cannot change your own site access.');
    if (action === 'grant') {
      if (await isSiteAdmin(tx, userId)) throw new ConflictError('Already a site administrator.');
      try {
        await insertSiteAdmin(tx, userId);
      } catch (error) {
        const cause = (error as Error)?.cause ?? error;
        if ((cause as { code?: string })?.code === '23503'
            && (cause as { constraint_name?: string }).constraint_name === 'site_admins_user_id_fkey') {
          throw new NotFoundError('Account not found.');
        }
        throw error;
      }
    } else if (!await deleteSiteAdmin(tx, userId)) {
      throw new NotFoundError('Site administrator not found.');
    }
    await appendSiteAudit(tx, { actorId, targetId: userId, targetLabel: null, subjectId: null, action, reason, changedFields: [] });
    return { success: true };
  });
}

export function getSitePlayer(playerId: string) {
  return siteRead(async tx => {
    const player = await findSitePlayer(tx, playerId);
    if (!player) throw new NotFoundError('Player not found.');
    return player;
  });
}

export async function correctSitePlayer(input: SiteAdminCorrection) {
  return siteWrite(async (tx, actorId) => {
    const player = await findSitePlayer(tx, input.playerId, true);
    if (!player) throw new NotFoundError('Player not found.');
    const fields = ['full_name', 'nickname'] as const;
    if (fields.some(field => player[field] !== input.expected[field])) {
      throw new ConflictError('Player details changed. Reload the player before saving.');
    }
    const changedFields = fields.filter(field => player[field] !== input[field]);
    if (!changedFields.length) throw new BadRequestError('No changes to save.');
    const updated = await updateSitePlayer(tx, player.id, input);
    await appendSiteAudit(tx, {
      actorId, targetId: player.id, targetLabel: null, subjectId: null, action: 'correct_player', reason: input.reason, changedFields,
    });
    return updated;
  });
}
