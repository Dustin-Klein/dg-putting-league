import 'server-only';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { players, site_admin_audit, site_admins } from '@/lib/db/schema';
import { toIsoTimestamp } from '@/lib/db/mappers';
import type { Executor, Tx } from '@/lib/db/tx';
import type { SiteAdminAuditEntry, SiteAdminPlayer } from '@/lib/types/site-admin';

/** Isolated from event/league locks. All site writes, including recovery, take this first. */
export async function lockSiteAdministration(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('site-admin', 0))`);
}

export async function isSiteAdmin(ex: Executor, userId: string): Promise<boolean> {
  const [row] = await ex.select({ id: site_admins.user_id }).from(site_admins)
    .where(eq(site_admins.user_id, userId));
  return !!row;
}

export async function listSiteAdmins(ex: Executor) {
  const rows = await ex.select({ userId: site_admins.user_id, grantedAt: site_admins.granted_at })
    .from(site_admins).orderBy(asc(site_admins.granted_at), asc(site_admins.user_id));
  return rows.map(row => ({ ...row, grantedAt: toIsoTimestamp(row.grantedAt) }));
}

// Column-specific INSERT privileges leave the server-generated timestamps and
// sequence outside the application's control. The FK checks the exact Auth UUID.
export async function insertSiteAdmin(ex: Executor, userId: string) {
  await ex.execute(sql`insert into ${site_admins} (user_id) values (${userId})`);
}

export async function deleteSiteAdmin(ex: Executor, userId: string) {
  const rows = await ex.delete(site_admins).where(eq(site_admins.user_id, userId))
    .returning({ id: site_admins.user_id });
  return rows.length > 0;
}

export async function appendSiteAudit(
  ex: Executor,
  entry: Omit<SiteAdminAuditEntry, 'id' | 'createdAt' | 'actorId' | 'action'> & {
    actorId: string;
    action: Exclude<SiteAdminAuditEntry['action'], 'bootstrap'>;
  }
) {
  await ex.execute(sql`
    insert into ${site_admin_audit} (actor_id, target_id, action, reason, changed_fields)
    values (${entry.actorId}, ${entry.targetId}, ${entry.action}, ${entry.reason},
      ${sql.param(entry.changedFields, site_admin_audit.changed_fields)})
  `);
}

export async function recentSiteAudit(ex: Executor): Promise<SiteAdminAuditEntry[]> {
  const rows = await ex.select({
    id: site_admin_audit.id,
    createdAt: site_admin_audit.created_at,
    actorId: site_admin_audit.actor_id,
    targetId: site_admin_audit.target_id,
    action: site_admin_audit.action,
    reason: site_admin_audit.reason,
    changedFields: site_admin_audit.changed_fields,
  }).from(site_admin_audit).orderBy(desc(site_admin_audit.id)).limit(50);
  // site_admin_audit_valid enforces the action, reason and field allowlists.
  return rows.map(row => ({
    ...row, id: String(row.id), createdAt: toIsoTimestamp(row.createdAt),
  } as SiteAdminAuditEntry));
}

const playerFields = {
  id: players.id, player_number: players.player_number,
  full_name: players.full_name, nickname: players.nickname,
};

export async function findSitePlayer(ex: Executor, id: string, lock = false): Promise<SiteAdminPlayer | null> {
  const query = ex.select(playerFields).from(players).where(eq(players.id, id));
  const [row] = await (lock ? query.for('update') : query);
  return row ?? null;
}

export async function updateSitePlayer(
  ex: Executor, id: string, names: Pick<SiteAdminPlayer, 'full_name' | 'nickname'>
): Promise<SiteAdminPlayer> {
  const [row] = await ex.update(players)
    .set({ full_name: names.full_name, nickname: names.nickname })
    .where(eq(players.id, id)).returning(playerFields);
  return row;
}
