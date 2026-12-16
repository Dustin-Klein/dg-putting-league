import 'server-only';
import { withTransaction, type Tx } from '@/lib/db/tx';
import { ForbiddenError } from '@/lib/errors';
import { isSiteAdmin, lockSiteAdministration } from '@/lib/repositories/site-admin-repository.db';
import { authorizeSiteAdmin } from '@/lib/services/auth';

export async function siteRead<T>(read: (tx: Tx, actorId: string) => Promise<T>) {
  const { user, pg } = await authorizeSiteAdmin();
  return withTransaction(pg, async tx => {
    // The membership check and the returned data must see the same snapshot.
    if (!await isSiteAdmin(tx, user.id)) throw new ForbiddenError();
    return read(tx, user.id);
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

export async function siteWrite<T>(write: (tx: Tx, actorId: string) => Promise<T>) {
  const { user, pg } = await authorizeSiteAdmin();
  return withTransaction(pg, async tx => {
    await lockSiteAdministration(tx);
    // A revocation may have committed while this request waited for the lock.
    if (!await isSiteAdmin(tx, user.id)) throw new ForbiddenError();
    return write(tx, user.id);
  });
}
