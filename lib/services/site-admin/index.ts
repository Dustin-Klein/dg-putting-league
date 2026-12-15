import 'server-only';
import { withTransaction, type Tx } from '@/lib/db/tx';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '@/lib/errors';
import {
  appendSiteAudit, deleteSiteAdmin, findSitePlayer, insertSiteAdmin,
  isSiteAdmin, listSiteAdmins, lockSiteAdministration, recentSiteAudit, updateSitePlayer,
} from '@/lib/repositories/site-admin-repository.db';
import { authorizeSiteAdmin } from '@/lib/services/auth';
import type { SiteAdminChange, SiteAdminCorrection, SiteAdminDashboard } from '@/lib/types/site-admin';

async function siteRead<T>(read: (tx: Tx, actorId: string) => Promise<T>) {
  const { user, pg } = await authorizeSiteAdmin();
  return withTransaction(pg, async tx => {
    // The membership check and the returned data must see the same snapshot.
    if (!await isSiteAdmin(tx, user.id)) throw new ForbiddenError();
    return read(tx, user.id);
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

export function getSiteAdminDashboard(): Promise<SiteAdminDashboard> {
  return siteRead(async (tx, userId) => ({
    userId,
    admins: await listSiteAdmins(tx),
    audit: await recentSiteAudit(tx),
  }));
}

async function siteWrite<T>(write: (tx: Tx, actorId: string) => Promise<T>) {
  const { user, pg } = await authorizeSiteAdmin();
  return withTransaction(pg, async tx => {
    await lockSiteAdministration(tx);
    // A revocation may have committed while this request waited for the lock.
    if (!await isSiteAdmin(tx, user.id)) throw new ForbiddenError();
    return write(tx, user.id);
  });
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
    await appendSiteAudit(tx, { actorId, targetId: userId, action, reason, changedFields: [] });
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
      actorId, targetId: player.id, action: 'correct_player', reason: input.reason, changedFields,
    });
    return updated;
  });
}
