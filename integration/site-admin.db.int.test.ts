import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { players, site_admin_audit } from '@/lib/db/schema';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '@/lib/errors';
import { insertSiteAdmin, isSiteAdmin, recentSiteAudit } from '@/lib/repositories/site-admin-repository.db';
import { authorizeSiteAdmin } from '@/lib/services/auth';
import { changeSiteAdmin, correctSitePlayer, getSiteAdminDashboard, getSitePlayer } from '@/lib/services/site-admin';
import type { SiteAdminCorrection } from '@/lib/types/site-admin';
import { closeDb, createTestDb, withRollback } from './db/harness';

jest.mock('@/lib/services/auth', () => ({ authorizeSiteAdmin: jest.fn() }));

const db = createTestDb();
const admin = postgres(
  process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  { max: 1 }
);
const actor = randomUUID();
const target = randomUUID();
const actorEmail = actor + '@example.test';
const targetEmail = target + '@example.test';

beforeAll(async () => {
  await admin`insert into auth.users (id, email) values (${actor}, ${actorEmail}), (${target}, ${targetEmail})`;
});
afterAll(async () => {
  try {
    await admin`delete from auth.users where id in (${actor}, ${target})`;
  } finally {
    await admin.end();
    await closeDb(db);
  }
});

it('checks membership again in the snapshot used for each privileged read', async () => {
  (authorizeSiteAdmin as jest.Mock).mockResolvedValue({ pg: db, user: { id: actor } });
  await expect(getSiteAdminDashboard()).rejects.toThrow(ForbiddenError);
  await expect(getSitePlayer(randomUUID())).rejects.toThrow(ForbiddenError);
});

it('grants only existing accounts, guards self and duplicate changes, and audits both operations', async () => {
  await withRollback(db, async tx => {
    (authorizeSiteAdmin as jest.Mock).mockResolvedValue({ pg: tx, user: { id: actor } });
    await insertSiteAdmin(tx, actor);
    const grant = { action: 'grant', userId: target, reason: 'onboarding' } as const;
    await expect(changeSiteAdmin({ ...grant, userId: randomUUID() })).rejects.toThrow(NotFoundError);
    await expect(changeSiteAdmin({ ...grant, action: 'revoke', userId: actor.toUpperCase() }))
      .rejects.toThrow(BadRequestError);
    await changeSiteAdmin(grant);
    await expect(changeSiteAdmin(grant)).rejects.toThrow(ConflictError);
    expect(await isSiteAdmin(tx, target)).toBe(true);
    await changeSiteAdmin({ action: 'revoke', userId: target, reason: 'offboarding' });
    expect(await isSiteAdmin(tx, target)).toBe(false);
    const { audit } = await getSiteAdminDashboard();
    const accounts = { actorEmail, targetId: target, subjectId: null, subjectEmail: targetEmail };
    expect(audit.filter(row => row.actorId === actor)).toEqual([
      expect.objectContaining({ ...accounts, action: 'revoke', reason: 'offboarding', changedFields: [] }),
      expect.objectContaining({ ...accounts, action: 'grant', reason: 'onboarding', changedFields: [] }),
    ]);
  });
});

it('resolves current actor and account-target emails without losing history for missing accounts', async () => {
  const account = randomUUID();
  const email = account + '@example.test';
  const updated = 'changed-' + email;
  await admin`insert into auth.users (id, email) values (${account}, ${email})`;
  try {
    await withRollback(db, async tx => {
      await tx.execute(sql`
        insert into ${site_admin_audit} (actor_id, target_id, action, reason) values
          (null, ${account}, 'bootstrap', 'onboarding'),
          (${account}, ${target}, 'grant', 'coverage'),
          (${actor}, ${account}, 'revoke', 'offboarding')
      `);
      async function check(current: string | null) {
        const rows = (await recentSiteAudit(tx)).filter(row => row.actorId === account || row.targetId === account);
        expect(rows).toMatchObject([
          { action: 'revoke', actorEmail, subjectId: null, subjectEmail: current },
          { action: 'grant', actorEmail: current, subjectId: null, subjectEmail: targetEmail },
          { action: 'bootstrap', actorId: null, actorEmail: null, subjectId: null, subjectEmail: current },
        ]);
      }
      await check(email);
      await admin`update auth.users set email = ${updated} where id = ${account}`;
      await check(updated);
      await admin`delete from auth.users where id = ${account}`;
      await check(null);
    });
  } finally {
    await admin`delete from auth.users where id = ${account}`;
  }
});

it('locks the exact player, rejects stale edits and rolls back if the audit insert fails', async () => {
  await withRollback(db, async tx => {
    (authorizeSiteAdmin as jest.Mock).mockResolvedValue({ pg: tx, user: { id: actor } });
    await insertSiteAdmin(tx, actor);
    const [row] = await tx.insert(players).values({ full_name: 'Before' })
      .returning({ id: players.id, player_number: players.player_number });
    const expected = { full_name: 'Before', nickname: null };
    const correction: SiteAdminCorrection = {
      playerId: row.id, expected, full_name: 'After', nickname: 'Ace', reason: 'player_request',
    };
    await expect(correctSitePlayer({ ...correction, reason: 'invalid' as SiteAdminCorrection['reason'] }))
      .rejects.toThrow();
    expect(await getSitePlayer(row.id)).toEqual({ ...row, ...expected });
    await expect(correctSitePlayer({ ...correction, ...expected })).rejects.toThrow(BadRequestError);
    expect(await correctSitePlayer(correction)).toEqual({ ...row, full_name: 'After', nickname: 'Ace' });
    await expect(correctSitePlayer(correction)).rejects.toThrow(ConflictError);
    expect((await recentSiteAudit(tx)).filter(entry => entry.targetId === row.id)).toEqual([{
      id: expect.any(String), createdAt: expect.any(String), actorId: actor, actorEmail, targetId: row.id,
      targetLabel: null, subjectId: null, subjectEmail: null,
      action: 'correct_player', reason: 'player_request', changedFields: ['full_name', 'nickname'],
    }]);
  });
});

it('serializes mutual revocations and refuses the stale actor after the lock', async () => {
  try {
    await insertSiteAdmin(db, actor);
    await insertSiteAdmin(db, target);
    (authorizeSiteAdmin as jest.Mock)
      .mockResolvedValueOnce({ pg: db, user: { id: actor } })
      .mockResolvedValueOnce({ pg: db, user: { id: target } });
    const results = await Promise.allSettled([target, actor].map(userId =>
      changeSiteAdmin({ action: 'revoke', userId, reason: 'security' })));
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'rejected')?.reason).toBeInstanceOf(ForbiddenError);
    expect(await isSiteAdmin(db, actor)).not.toBe(await isSiteAdmin(db, target));
  } finally {
    await admin`delete from putting_league.site_admins where user_id in (${actor}, ${target})`;
    await admin`delete from putting_league.site_admin_audit where actor_id in (${actor}, ${target})`;
  }
});
