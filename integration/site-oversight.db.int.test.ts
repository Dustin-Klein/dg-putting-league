import { randomUUID } from 'node:crypto';
import { eq, inArray, like, sql } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import postgres from 'postgres';
import { PUT as verify } from '@/app/api/site-admin/leagues/[leagueId]/verification/route';
import { POST as createLeague } from '@/app/api/league/route';
import { GET as listLeagues } from '@/app/api/site-admin/leagues/route';
import { DELETE as deleteLeague, PATCH as editLeague } from '@/app/api/site-admin/leagues/[leagueId]/route';
import { POST as transferOwner } from '@/app/api/site-admin/leagues/[leagueId]/owner/route';
import { POST as addAdmin } from '@/app/api/site-admin/leagues/[leagueId]/admins/route';
import { GET as listOwners } from '@/app/api/site-admin/owners/route';
import { PUT as cover } from '@/app/api/site-admin/owners/[ownerId]/coverage/route';
import { DELETE as removeAdmin } from '@/app/api/site-admin/leagues/[leagueId]/admins/[userId]/route';
import { POST as restore } from '@/app/api/site-admin/deleted/[copyId]/restore/route';
import { restoreCopyTx } from '@/lib/services/site-admin/restore';
import { GET as listDeleted } from '@/app/api/site-admin/deleted/route';
import { GET as listEvents } from '@/app/api/site-admin/events/route';
import { DELETE as deleteEvent, PATCH as editEvent } from '@/app/api/site-admin/events/[eventId]/route';
import { _createDbForTests, _getDb } from '@/lib/db/client';
import { events, frame_results, league_admins, owner_comps, owner_nights, owner_subscriptions, leagues, match_frames, rate_limits } from '@/lib/db/schema';
import { lockEvent, type Executor, type Tx } from '@/lib/db/tx';
import { entryZoneStamp } from '@/lib/repositories/frame-repository.db';
import { getLeagueById, insertLeagueAdmin } from '@/lib/repositories/league-repository.db';
import { deleteSiteAdmin, insertSiteAdmin } from '@/lib/repositories/site-admin-repository.db';
import { deleteEvent as deleteCoordinatorEvent } from '@/lib/services/event';
import { deleteLeague as deleteCoordinatorLeague } from '@/lib/services/league';
import { addSiteLeagueAdmin, changeSiteAdmin, getSiteAdminDashboard, setSiteOwnerCoverage, transferSiteLeagueOwner } from '@/lib/services/site-admin';
import { createClient } from '@/lib/supabase/server';
import type { DeletedItem, SiteEventRow, SiteLeagueRow, SiteOwnerList, SiteOwnerRow } from '@/lib/types/site-admin';
import { closeDb, createTestDb, TEST_DATABASE_URL, withRollback } from './db/harness';
import { playOutBracket } from './db/play';
import { cleanupLeague, seedBracket, seedEvent, seedLeague } from './db/seed';
import { testUsers } from './db/users';

// Keep real routes, rate limits, authorization, locks, repositories and app_server grants.
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
jest.mock('@/lib/db/client', () => ({ ...jest.requireActual('@/lib/db/client'), _getDb: jest.fn() }));

const db = createTestDb();
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
const users = testUsers();
type Account = Awaited<ReturnType<typeof users.create>>;
let actor: Account;
let owner: Account;
let member: Account;
let other: Account;
const reason = 'organizer_request';
const expectedEvent = { event_date: '2026-10-08', location: 'Integration test' };
const base = 'http://localhost:3100/api/site-admin';
beforeAll(async () => {
  actor = await users.create();
  owner = await users.create();
  member = await users.create();
  other = await users.create();
});
afterAll(async () => {
  await users.cleanup();
  await admin.end();
  await closeDb(db);
});

function signIn(ex: Executor, aal = 'aal2', account = actor) {
  (_getDb as jest.Mock).mockReturnValue(ex);
  (createClient as jest.Mock).mockResolvedValue({ auth: {
    getUser: async () => ({ data: { user: {
      id: account.id, factors: [{ factor_type: 'totp', status: 'verified' }],
    } } }),
    getClaims: async () => ({ data: { claims: { sub: account.id, aal, amr: ['password', 'totp'] } } }),
  } });
}

function request(method: string, path: string, body?: unknown) {
  return new Request(base + path, {
    method, body: JSON.stringify(body), headers: { 'x-real-ip': actor.id },
  });
}

function leagueApi(leagueId: string) {
  const path = '/leagues/' + leagueId;
  const context = { params: Promise.resolve({ leagueId }) };
  return {
    verify: (historyVerified: boolean) => verify(request('PUT', path + '/verification', { historyVerified, reason }), context),
    patch: (body: unknown) => editLeague(request('PATCH', path, body), context),
    add: (email: string) => addAdmin(request('POST', path + '/admins', { email, reason }), context),
    remove: (userId: string) => removeAdmin(request('DELETE', path + '/admins/' + userId, { reason }),
      { params: Promise.resolve({ leagueId, userId }) }),
    transfer: (email: string, confirmName: string) =>
      transferOwner(request('POST', path + '/owner', { email, confirmName, reason }), context),
    delete: (confirmName: string) => deleteLeague(request('DELETE', path, { confirmName, reason }), context),
  };
}

const setCoverage = (ownerId: string, coverage: unknown, extra = {}) =>
  cover(request('PUT', `/owners/${ownerId}/coverage`, { coverage, reason, ...extra }), { params: Promise.resolve({ ownerId }) });

function eventApi(eventId: string) {
  const path = '/events/' + eventId;
  const context = { params: Promise.resolve({ eventId }) };
  return {
    patch: (body: unknown) => editEvent(request('PATCH', path, body), context),
    delete: (confirmDate: string) => deleteEvent(request('DELETE', path, { confirmDate, reason }), context),
  };
}

async function response(promise: Promise<Response>, status = 200) {
  const result = await promise;
  expect(result.headers.get('cache-control')).toBe('private, no-store');
  expect(result.status).toBe(status);
  return result.json();
}

async function history() {
  const { audit } = await getSiteAdminDashboard();
  return audit.filter(entry => entry.actorId === actor.id);
}

async function setup(tx: Tx) {
  signIn(tx);
  await insertSiteAdmin(tx, actor.id);
  const { leagueId } = await seedLeague(tx);
  await insertLeagueAdmin(tx, leagueId, owner.id, 'owner');
  const { name, city } = (await getLeagueById(tx, leagueId))!;
  return { leagueId, api: leagueApi(leagueId), expected: { name, city } };
}

it.each(['unverified', 'revoked'])('denies all oversight endpoints with %s access even as a local owner', async mode => {
  await withRollback(db, async tx => {
    const { leagueId, eventId } = await seedEvent(tx, { players: 0 });
    await insertLeagueAdmin(tx, leagueId, actor.id, 'owner');
    await insertSiteAdmin(tx, actor.id);
    if (mode === 'revoked') await deleteSiteAdmin(tx, actor.id);
    signIn(tx, mode === 'unverified' ? 'aal1' : 'aal2');
    const league = leagueApi(leagueId);
    const event = eventApi(eventId);
    const { name, city } = (await getLeagueById(tx, leagueId))!;
    await response(listLeagues(request('GET', '/leagues')), 403);
    await response(listOwners(request('GET', '/owners')), 403);
    await response(listEvents(request('GET', '/events')), 403);
    await response(listDeleted(request('GET', '/deleted')), 403);
    await response(restoreApi(1), 403);
    await response(league.patch({ name: 'Test', expected: { name, city }, reason }), 403);
    await response(league.verify(true), 403);
    await response(setCoverage(actor.id, { through: null }), 403);
    expect(await tx.select().from(owner_comps).where(eq(owner_comps.owner_id, actor.id))).toEqual([]);
    await response(league.add(member.email), 403);
    await response(league.remove(member.id), 403);
    await response(league.transfer(member.email, name), 403);
    await response(event.patch({ location: null, expected: expectedEvent, reason }), 403);
    await response(event.delete(expectedEvent.event_date), 403);
    await response(league.delete(name), 403);
  });
});

it('lists every league including empty and ownerless ones, with counts independent of admin count', async () => {
  await withRollback(db, async tx => {
    const { leagueId } = await setup(tx);
    await insertLeagueAdmin(tx, leagueId, member.id, 'admin');
    const empty = await seedLeague(tx);
    const live = await seedEvent(tx, { leagueId, players: 0, status: 'bracket' });
    const next = await seedEvent(tx, { leagueId, players: 0, status: 'pre-bracket' });
    const last = await seedEvent(tx, { leagueId, players: 0, status: 'completed' });
    await tx.update(events).set({ event_date: '2026-09-01' }).where(eq(events.id, next.eventId));
    await tx.update(events).set({ event_date: '2026-11-01' }).where(eq(events.id, last.eventId));
    const { leagues }: { leagues: SiteLeagueRow[] } = await response(listLeagues(request('GET', '/leagues')));
    const ours = leagues.filter(row => [leagueId, empty.leagueId].includes(row.id));
    expect(ours.map(row => row.name)).toEqual(ours.map(row => row.name).sort());
    const ownerRow = { userId: owner.id, email: owner.email, role: 'owner' };
    expect(ours.find(row => row.id === leagueId)).toMatchObject({
      owner: ownerRow, admins: [ownerRow, { userId: member.id, email: member.email, role: 'admin' }],
      eventCount: 3, activeEventCount: 2, nextEventDate: '2026-09-01', lastEventDate: '2026-11-01',
      liveEventId: live.eventId, createdAt: expect.any(String),
    });
    expect(ours.find(row => row.id === empty.leagueId)).toMatchObject({
      owner: null, subscribed: false, admins: [], eventCount: 0, activeEventCount: 0,
      liveEventId: null, nextEventDate: null, lastEventDate: null,
    });
    expect(await history()).toEqual([]);
  });
});

it.each(['true', undefined])('lists each owner once with their leagues and unreleased nights, with limits %s', async enforced => {
  const env = jest.replaceProperty(process, 'env', { ...process.env, BILLING_ENFORCED: enforced });
  try {
    await withRollback(db, async tx => {
      const { leagueId } = await setup(tx);
      await insertLeagueAdmin(tx, leagueId, member.id, 'admin');
      const second = await seedLeague(tx);
      await insertLeagueAdmin(tx, second.leagueId, owner.id, 'owner');
      const third = await seedLeague(tx);
      await insertLeagueAdmin(tx, third.leagueId, other.id, 'owner');
      const ownerless = await seedLeague(tx);
      await tx.insert(owner_nights).values([
        { owner_id: owner.id, event_id: randomUUID(), covered_by: 'complimentary' },
        { owner_id: owner.id, event_id: randomUUID(), covered_by: 'free', released_at: '2026-12-01T00:00:00Z' },
        { owner_id: member.id, event_id: randomUUID(), covered_by: 'free' },
      ]);
      await setSiteOwnerCoverage(owner.id, { coverage: { through: '2027-03-31' }, reason });

      const { limitsOn, owners }: SiteOwnerList = await response(listOwners(request('GET', '/owners')));
      expect(limitsOn).toBe(enforced === 'true');
      const owned = async (id: string) => {
        const { name, city } = (await getLeagueById(tx, id))!;
        return { id, name, city };
      };
      const both = [await owned(leagueId), await owned(second.leagueId)].sort((a, b) => a.name < b.name ? -1 : 1);
      expect(owners.filter(row => row.userId === owner.id)).toEqual([
        { userId: owner.id, email: owner.email, coverage: { through: '2027-03-31' }, subscribed: false, nightsUsed: 1, leagues: both },
      ]);
      expect(owners.filter(row => row.userId === other.id)).toEqual([
        { userId: other.id, email: other.email, coverage: null, subscribed: false, nightsUsed: 0, leagues: [await owned(third.leagueId)] },
      ]);
      expect(owners.some(row => row.userId === member.id)).toBe(false);
      expect(owners.flatMap(row => row.leagues).some(league => league.id === ownerless.leagueId)).toBe(false);
    });
  } finally {
    env.restore();
  }
});

it('trims league names and rejects blank names and embedded controls on creation and oversight edits', async () => {
  await withRollback(db, async tx => {
    const { api, expected } = await setup(tx);
    const create = (name: string) => createLeague(new NextRequest('http://localhost:3100/api/league', {
      method: 'POST', body: JSON.stringify({ name }), headers: { 'x-real-ip': actor.id },
    }));
    const error = 'League name must be 1–255 characters without control characters.';
    const invalid = ['', '   ', '\t\n', 'A\nB', 'A\rB', 'A\tB', 'A\u0001B', 'A\u0085B', 'A\u2028B', 'A\u2029B'];
    for (const name of invalid) {
      const rejected = await create(name);
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toEqual({ error });
      expect(await response(api.patch({ name, expected, reason }), 400)).toEqual({ error });
    }
    // The rejections above use up the strict per-minute limits.
    await tx.delete(rate_limits).where(like(rate_limits.key, actor.id + ':%'));
    const name = 'New ' + randomUUID();
    const created = await create('  ' + name + '  ');
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ name });
    const edited = await response(api.patch({ name: '  ' + name + ' edited  ', expected, reason }));
    expect(edited.name).toBe(name + ' edited');
  });
});

it('lets a site admin repair a legacy multiline name before confirming transfer and deletion', async () => {
  await withRollback(db, async tx => {
    const { leagueId, api, expected } = await setup(tx);
    const legacy = { ...expected, name: '  Legacy\r\nLeague\t' + leagueId + '  ' };
    await tx.update(leagues).set({ name: legacy.name }).where(eq(leagues.id, leagueId));
    const name = 'Repaired ' + leagueId;
    await response(api.patch({ name, expected: { ...legacy, name: legacy.name.trim() }, reason }), 409);
    expect(await response(api.patch({ name, expected: legacy, reason }))).toMatchObject({ name });
    expect(await getLeagueById(tx, leagueId)).toMatchObject({ name });
    expect((await response(api.transfer(member.email, name))).owner.userId).toBe(member.id);
    expect(await response(api.delete(name))).toEqual({ deleted: true });
    expect(await history()).toMatchObject([
      { action: 'delete_league', targetLabel: name },
      { action: 'transfer_league_owner', targetLabel: name },
      { action: 'update_league', targetLabel: legacy.name },
    ]);
  });
});

it('requires exact nonblank confirmations even for legacy blank league names', async () => {
  await withRollback(db, async tx => {
    const { leagueId, api, expected } = await setup(tx);
    const { eventId } = await seedEvent(tx, { leagueId, players: 0 });
    for (const value of ['', '   ', ' ' + expectedEvent.event_date, expectedEvent.event_date + ' ']) {
      await response(eventApi(eventId).delete(value), 400);
    }
    await response(api.delete(' ' + expected.name), 400);
    await response(api.transfer(member.email, expected.name + ' '), 400);
    for (const name of ['', '   ']) {
      await tx.update(leagues).set({ name, city: leagueId }).where(eq(leagues.id, leagueId));
      await response(api.delete(name), 400);
      await response(api.transfer(member.email, name), 400);
    }
    expect(await history()).toEqual([]);
    expect(await getLeagueById(tx, leagueId)).toMatchObject({ id: leagueId });
    expect(await tx.select().from(events).where(eq(events.id, eventId))).toHaveLength(1);
  });
});

it.each(['site', 'coordinator'])('%s league deletion removes exclusive hand-entered frames and keeps shared frames', async path => {
  await withRollback(db, async tx => {
    const { leagueId, api, expected } = await setup(tx);
    const first = await seedEvent(tx, { leagueId, players: 1 });
    const second = await seedEvent(tx, { leagueId, players: 1 });
    const outside = await seedEvent(tx, { players: 1 });
    const [exclusive, shared, untouched] = await tx.insert(match_frames)
      .values([{ frame_number: 1 }, { frame_number: 2 }, { frame_number: 3 }])
      .returning({ id: match_frames.id });
    const result = (frameId: string, playerId: string, order: number) => ({
      match_frame_id: frameId, event_player_id: playerId, putts_made: 2, points_earned: 2,
      order_in_frame: order, ...entryZoneStamp(playerId),
    });
    await tx.insert(frame_results).values([
      result(exclusive.id, first.eventPlayerIds[0], 1),
      result(exclusive.id, second.eventPlayerIds[0], 2),
      result(shared.id, first.eventPlayerIds[0], 1),
      result(shared.id, outside.eventPlayerIds[0], 2),
    ]);
    if (path === 'site') {
      await response(api.delete(expected.name));
    } else {
      signIn(tx, 'aal1', owner);
      await deleteCoordinatorLeague(leagueId);
    }
    const ids = [exclusive.id, shared.id, untouched.id];
    const remaining = await tx.select({ id: match_frames.id }).from(match_frames).where(inArray(match_frames.id, ids));
    expect(remaining.map(row => row.id).sort()).toEqual([shared.id, untouched.id].sort());
    const results = await tx.select().from(frame_results).where(inArray(frame_results.match_frame_id, ids));
    expect(results).toMatchObject([{ match_frame_id: shared.id, event_player_id: outside.eventPlayerIds[0] }]);
  });
});

it('compares both locked league fields, enforces typed confirmation and audits one row per edit and cascade', async () => {
  await withRollback(db, async tx => {
    const { leagueId, api, expected } = await setup(tx);
    const { eventId } = await seedEvent(tx, { leagueId, players: 2 });
    const name = 'Renamed ' + leagueId;
    await response(api.patch({ expected, city: null, reason: 'typo' }), 400);
    await response(api.patch({ expected, name: ' ', reason }), 400);
    await response(api.patch({ expected, name, reason, actorId: owner.id }), 400);
    await response(api.patch({ expected, name: expected.name, reason }), 400);
    expect(await response(api.patch({ expected, name, city: null, reason }))).toMatchObject({ id: leagueId, name, city: null });
    await response(api.patch({ expected, city: 'Other', reason }), 409);
    await response(api.delete(expected.name), 400);
    expect(await getLeagueById(tx, leagueId)).toMatchObject({ name, city: null });
    expect(await response(api.delete(name))).toEqual({ deleted: true });
    expect(await getLeagueById(tx, leagueId)).toBeNull();
    expect(await tx.select().from(events).where(eq(events.id, eventId))).toEqual([]);
    const entry = { targetId: leagueId, subjectId: null, reason };
    expect(await history()).toMatchObject([
      { ...entry, action: 'delete_league', targetLabel: name, changedFields: [] },
      { ...entry, action: 'update_league', targetLabel: expected.name, changedFields: ['name', 'city'] },
    ]);
  });
});

it('preserves omitted values, reports duplicate leagues and audits only effective changes', async () => {
  await withRollback(db, async tx => {
    const { leagueId, api, expected } = await setup(tx);
    const duplicate = await seedLeague(tx);
    const { name } = (await getLeagueById(tx, duplicate.leagueId))!;
    await response(api.patch({ name, expected, reason }), 409);
    expect(await response(api.patch({ city: null, expected, reason }))).toMatchObject({ name: expected.name, city: null });
    const { eventId } = await seedEvent(tx, { leagueId, players: 0 });
    expect(await response(eventApi(eventId).patch({ expected: expectedEvent, location: null, reason })))
      .toMatchObject({ eventDate: expectedEvent.event_date, location: null });
    expect(await history()).toMatchObject([
      { targetId: eventId, action: 'update_event', changedFields: ['location'] },
      { targetId: leagueId, action: 'update_league', changedFields: ['city'] },
    ]);
  });
});

it('scopes membership changes, promotes an existing admin, and retains the previous owner', async () => {
  await withRollback(db, async tx => {
    const { api, expected, leagueId } = await setup(tx);
    const foreign = await seedLeague(tx);
    await insertLeagueAdmin(tx, foreign.leagueId, other.id, 'admin');
    await response(api.remove(other.id), 404);
    await response(api.remove(owner.id), 400);
    await response(api.remove(actor.id.toUpperCase()), 400);
    await response(api.add(actor.email.toUpperCase()), 400);
    await response(api.transfer(actor.email, expected.name), 400);
    await response(api.transfer(member.email, expected.name + ' '), 400);
    await response(api.add(randomUUID() + '@example.test'), 404);
    await response(api.transfer(randomUUID() + '@example.test', expected.name), 404);
    const added = await response(api.add(member.email.toUpperCase()));
    expect(added.admins).toHaveLength(2);
    await response(api.add(member.email), 409);
    await response(api.add(owner.email), 409);
    const promoted = await response(api.transfer(member.email, expected.name));
    expect(promoted.admins).toEqual([
      { role: 'owner', email: member.email, userId: member.id },
      { role: 'admin', email: owner.email, userId: owner.id },
    ]);
    expect(promoted.owner).toEqual(promoted.admins[0]);
    await response(api.transfer(member.email, expected.name), 409);
    await response(api.remove(member.id), 400);
    expect((await response(api.remove(owner.id))).admins).toEqual([promoted.owner]);
    const entry = { targetId: leagueId, targetLabel: expected.name, actorEmail: actor.email, reason };
    expect(await history()).toMatchObject([
      { ...entry, action: 'remove_league_admin', subjectId: owner.id, subjectEmail: owner.email, changedFields: ['admins'] },
      { ...entry, action: 'transfer_league_owner', subjectId: member.id, subjectEmail: member.email, changedFields: ['owner'] },
      { ...entry, action: 'add_league_admin', subjectId: member.id, subjectEmail: member.email, changedFields: ['admins'] },
    ]);
  });
});

it('requires an active non-anonymous owner and can assign an owner to a legacy league', async () => {
  const banned = await users.create();
  const anonymous = await users.create();
  const deleted = await users.create();
  await admin`update auth.users set banned_until = now() + interval '1 day' where id = ${banned.id}`;
  await admin`update auth.users set is_anonymous = true where id = ${anonymous.id}`;
  await admin`update auth.users set deleted_at = now() where id = ${deleted.id}`;
  await withRollback(db, async tx => {
    signIn(tx);
    await insertSiteAdmin(tx, actor.id);
    const { leagueId } = await seedLeague(tx);
    const { name } = (await getLeagueById(tx, leagueId))!;
    const api = leagueApi(leagueId);
    for (const user of [banned, anonymous, deleted]) {
      await response(api.transfer(user.email, name), 404);
      await response(api.add(user.email), 404);
    }
    const row = await response(api.transfer(member.email, name));
    expect(row.admins).toEqual([{ userId: member.id, email: member.email, role: 'owner' }]);
    expect(await history()).toHaveLength(1);
  });
});

it.each([
  ['transfer', 'ban'],
  ['transfer', 'soft delete'],
  ['add', 'email change'],
  ['add', 'ban'],
])('rolls back %s after a concurrent Auth %s', async (operation, change) => {
  const target = await users.create();
  const inserting = Promise.withResolvers<void>();
  let watching = false;
  const connection = _createDbForTests(TEST_DATABASE_URL, {
    onQuery(query) {
      if (watching && query.includes('insert into "putting_league"."league_admins"')) inserting.resolve();
    },
  });
  try {
    await withRollback(connection, async tx => {
      const { api, expected, leagueId } = await setup(tx);
      let pending!: Promise<Response>;
      await admin.begin(async auth => {
        // The initial lookup sees the eligible account. The membership FK must
        // wait for this connection to commit before the insert can finish.
        await auth`select id from auth.users where id = ${target.id} for update`;
        watching = true;
        pending = operation === 'transfer' ? api.transfer(target.email, expected.name) : api.add(target.email);
        await Promise.race([
          inserting.promise,
          pending.then(() => { throw new Error('Expected a membership insert'); }),
        ]);
        if (change === 'email change') {
          await auth`update auth.users set email = ${randomUUID() + '@example.test'} where id = ${target.id}`;
        } else if (change === 'soft delete') {
          await auth`update auth.users set deleted_at = now() where id = ${target.id}`;
        } else {
          await auth`update auth.users set banned_until = now() + interval '1 day' where id = ${target.id}`;
        }
      });
      await response(pending, 409);
      expect(await tx.select().from(league_admins).where(eq(league_admins.league_id, leagueId)))
        .toMatchObject([{ user_id: owner.id, role: 'owner' }]);
      expect(await history()).toEqual([]);
    });
  } finally {
    await closeDb(connection);
  }
});

it('keeps the original target label and resolves the current email until the account is deleted', async () => {
  const target = await users.create();
  const { leagueId } = await seedLeague(db);
  const { name } = (await getLeagueById(db, leagueId))!;
  const entry = { targetId: leagueId, targetLabel: name, subjectId: target.id };
  try {
    signIn(db);
    await insertSiteAdmin(db, actor.id);
    await addSiteLeagueAdmin(leagueId, { email: target.email, reason });
    expect(await history()).toMatchObject([{ ...entry, subjectEmail: target.email }]);
    const email = randomUUID() + '@example.test';
    await admin`update auth.users set email = ${email} where id = ${target.id}`;
    await db.update(leagues).set({ name: 'Renamed ' + leagueId }).where(eq(leagues.id, leagueId));
    expect(await history()).toMatchObject([{ ...entry, subjectEmail: email }]);
    await admin`delete from auth.users where id = ${target.id}`;
    expect(await history()).toMatchObject([{ ...entry, subjectEmail: null }]);
  } finally {
    await cleanupLeague(db, { leagueId });
    await deleteSiteAdmin(db, actor.id);
    await admin`delete from putting_league.site_admin_audit where actor_id = ${actor.id}`;
  }
});

it('filters the event list inclusively, counts real bracket progress and omits private fields', async () => {
  await withRollback(db, async tx => {
    signIn(tx);
    await insertSiteAdmin(tx, actor.id);
    const { eventId, leagueId } = await seedBracket(tx, { teams: 4 });
    const played = await playOutBracket(tx, eventId, () => 'opponent1');
    const child = await seedEvent(tx, { leagueId, players: 1, status: 'created' });
    await tx.update(events).set({ parent_event_id: eventId, link_type: 'second_chance', event_date: '2026-10-09' })
      .where(eq(events.id, child.eventId));
    await seedEvent(tx, { players: 1, status: 'bracket' });
    const path = '/events?leagueId=' + leagueId;
    const { events: rows }: { events: SiteEventRow[] } =
      await response(listEvents(request('GET', path)));
    expect(rows.map(row => row.id)).toEqual([child.eventId, eventId]);
    expect(rows[0]).toMatchObject({
      linkType: 'second_chance', parentEventId: eventId, playerCount: 1, matchCount: 0, completedMatchCount: 0,
    });
    expect(rows[1]).toEqual({
      id: eventId, leagueId, leagueName: (await getLeagueById(tx, leagueId))!.name,
      eventDate: expectedEvent.event_date, location: expectedEvent.location, status: 'bracket',
      linkType: null, parentEventId: null, playerCount: 8, matchCount: played, completedMatchCount: played,
    });
    for (const query of ['&status=bracket', '&from=2026-10-08&to=2026-10-08']) {
      expect(await response(listEvents(request('GET', path + query)))).toEqual({ events: [rows[1]] });
    }
    for (const query of ['status=bad', 'leagueId=bad', 'from=2026-02-29', 'to=bad', 'from=2027-01-01&to=2026-01-01']) {
      await response(listEvents(request('GET', '/events?' + query)), 400);
    }
    expect(await history()).toEqual([]);
  });
});

it.each(['created', 'pre-bracket', 'bracket', 'completed'] as const)('guards event edits in %s and confirms the current date under lock', async status => {
  await withRollback(db, async tx => {
    const { leagueId, expected } = await setup(tx);
    const { eventId } = await seedEvent(tx, { leagueId, status, players: 1 });
    const api = eventApi(eventId);
    const patch = { expected: expectedEvent, event_date: '2027-03-21', location: null, reason };
    const editable = status === 'created' || status === 'pre-bracket';
    await response(api.patch({ ...patch, status: 'completed' }), 400);
    await response(api.patch({ ...patch, event_date: '2027-02-29' }), 400);
    if (editable) {
      expect(await response(api.patch(patch))).toMatchObject({
        id: eventId, leagueId, status, eventDate: patch.event_date, location: null, playerCount: 1,
      });
      await response(api.patch({ expected: expectedEvent, location: 'Changed', reason }), 409);
    } else {
      await response(api.patch(patch), 409);
    }
    await response(api.delete(editable ? expectedEvent.event_date : patch.event_date), 400);
    expect(await response(api.delete(editable ? patch.event_date : expectedEvent.event_date))).toEqual({ deleted: true });
    expect(await tx.select().from(events).where(eq(events.id, eventId))).toEqual([]);
    const entry = { targetId: eventId, subjectId: null, subjectEmail: null, reason };
    const original = expected.name + ' · ' + expectedEvent.event_date;
    const current = editable ? expected.name + ' · ' + patch.event_date : original;
    expect(await history()).toMatchObject([
      { ...entry, action: 'delete_event', targetLabel: current, changedFields: [] },
      ...(editable ? [{ ...entry, action: 'update_event', targetLabel: original, changedFields: ['event_date', 'location'] }] : []),
    ]);
  });
});

it.each([
  ['second_chance', 'second chance'], ['side', 'side'], ['makeup', 'makeup'],
] as const)('distinguishes %s from the same-date parent in edit and deletion history', async (linkType, readable) => {
  await withRollback(db, async tx => {
    const { leagueId, expected } = await setup(tx);
    const parent = await seedEvent(tx, { leagueId, status: 'bracket', players: 0 });
    const child = await seedEvent(tx, { leagueId, status: 'created', players: 0 });
    await tx.update(events).set({ parent_event_id: parent.eventId, link_type: linkType })
      .where(eq(events.id, child.eventId));
    const api = eventApi(child.eventId);
    await response(api.patch({ location: 'New venue', expected: expectedEvent, reason }));
    await response(api.delete(expectedEvent.event_date));
    await response(eventApi(parent.eventId).delete(expectedEvent.event_date));
    const label = expected.name + ' · ' + expectedEvent.event_date;
    const childLabel = label + ' · ' + readable;
    expect(await history()).toMatchObject([
      { action: 'delete_event', targetId: parent.eventId, targetLabel: label },
      { action: 'delete_event', targetId: child.eventId, targetLabel: childLabel },
      { action: 'update_event', targetId: child.eventId, targetLabel: childLabel },
    ]);
  });
});

it('preserves started second chances and records a single deletion when a created child cascades', async () => {
  await withRollback(db, async tx => {
    const { leagueId } = await setup(tx);
    const parent = await seedEvent(tx, { leagueId, status: 'bracket', players: 0 });
    const child = await seedEvent(tx, { leagueId, status: 'pre-bracket', players: 0 });
    await tx.update(events).set({ parent_event_id: parent.eventId, link_type: 'second_chance' })
      .where(eq(events.id, child.eventId));
    const api = eventApi(parent.eventId);
    await response(api.delete(expectedEvent.event_date), 409);
    expect(await tx.select().from(events).where(eq(events.league_id, leagueId))).toHaveLength(2);
    await tx.update(events).set({ status: 'created' }).where(eq(events.id, child.eventId));
    await response(api.delete(expectedEvent.event_date));
    expect(await tx.select().from(events).where(eq(events.league_id, leagueId))).toEqual([]);
    expect(await history()).toMatchObject([{ action: 'delete_event', targetId: parent.eventId }]);
  });
});

it('rolls back a transfer when its audit row fails', async () => {
  await withRollback(db, async tx => {
    const { leagueId, expected } = await setup(tx);
    await expect(transferSiteLeagueOwner(leagueId, {
      email: member.email, confirmName: expected.name, reason: 'invalid' as typeof reason,
    })).rejects.toThrow();
    expect(await tx.select().from(league_admins).where(eq(league_admins.league_id, leagueId)))
      .toMatchObject([{ user_id: owner.id, role: 'owner' }]);
    expect(await history()).toEqual([]);
  });
});

it('serializes competing transfers and denies a waiting transfer when revocation commits first', async () => {
  const seeded = await seedLeague(db);
  const { leagueId } = seeded;
  const { name: confirmName } = (await getLeagueById(db, leagueId))!;
  const owners = async () => (await db.select().from(league_admins).where(eq(league_admins.league_id, leagueId)))
    .filter(row => row.role === 'owner').map(row => row.user_id);
  const waiting = Promise.withResolvers<void>();
  const pendingDb = _createDbForTests(TEST_DATABASE_URL, {
    onQuery(query) {
      if (query.includes('pg_advisory_xact_lock')) waiting.resolve();
    },
  });
  try {
    await insertSiteAdmin(db, actor.id);
    await insertSiteAdmin(db, owner.id);
    await insertLeagueAdmin(db, leagueId, owner.id, 'owner');
    signIn(db);
    const transfer = (email: string) => transferSiteLeagueOwner(leagueId, { email, confirmName, reason });
    await Promise.all([transfer(member.email), transfer(other.email)]);
    const before = await owners();
    expect(before).toHaveLength(1);
    expect([member.id, other.id]).toContain(before[0]);
    expect(await history()).toHaveLength(2);

    // The separate connection still sees the old grant during initial authorization.
    // Commit the revocation only once the competing transfer has reached the lock.
    let pending!: Promise<Response>;
    await db.transaction(async tx => {
      signIn(tx, 'aal2', owner);
      await changeSiteAdmin({ action: 'revoke', userId: actor.id, reason: 'security' });
      signIn(pendingDb);
      pending = leagueApi(leagueId).transfer(owner.email, confirmName);
      await Promise.race([waiting.promise, pending.then(() => { throw new Error('Transfer skipped the site lock'); })]);
    });
    await response(pending, 403);
    expect(await owners()).toEqual(before);
    signIn(db, 'aal2', owner);
    expect(await history()).toHaveLength(2);
  } finally {
    await closeDb(pendingDb);
    await cleanupLeague(db, seeded);
    await admin`delete from putting_league.rate_limits where key = ${actor.id + ':site-admin:transfer-league-owner'}`;
    await admin`delete from putting_league.site_admins where user_id in (${actor.id}, ${owner.id})`;
    await admin`delete from putting_league.site_admin_audit where actor_id in (${actor.id}, ${owner.id})`;
  }
});

it('audits both directions of history verification and skips retries', async () => {
  await withRollback(db, async tx => {
    const { leagueId, api } = await setup(tx);
    for (const historyVerified of [true, true, false]) {
      expect(await response(api.verify(historyVerified))).toMatchObject({
        success: true, league: { id: leagueId, historyVerified },
      });
    }
    expect(await history()).toEqual(['unverify_league_history', 'verify_league_history'].map(action =>
      expect.objectContaining({ action, targetId: leagueId, reason, changedFields: ['history_verified'] })));
  });
});

async function ownerRow(userId: string) {
  const { owners }: SiteOwnerList = await response(listOwners(request('GET', '/owners')));
  return owners.find(row => row.userId === userId);
}

it('sets, changes and removes coverage, auditing only effective changes', async () => {
  await withRollback(db, async tx => {
    const { leagueId } = await setup(tx);
    const second = await seedLeague(tx);
    await insertLeagueAdmin(tx, second.leagueId, owner.id, 'owner');
    const set = (coverage: SiteOwnerRow['coverage']) => response(setCoverage(owner.id.toUpperCase(), coverage));
    const listed = async () => {
      const row = (await ownerRow(owner.id))!;
      expect(row.leagues.map(({ id }) => id).sort()).toEqual([leagueId, second.leagueId].sort());
      return row.coverage;
    };
    const { eventId } = await seedEvent(tx, { leagueId, players: 0 });
    expect(await listed()).toBeNull();
    await set(null);
    const dated = { through: '2027-03-31' };
    const open = { through: null };
    for (const coverage of [dated, dated, open, open]) {
      expect(await set(coverage)).toEqual({ coverage });
      expect(await listed()).toEqual(coverage);
      expect(await tx.select().from(owner_comps).where(eq(owner_comps.owner_id, owner.id)))
        .toMatchObject([{ covered_through: coverage.through, granted_by: actor.id }]);
    }
    expect(await set(null)).toEqual({ coverage: null });
    expect(await listed()).toBeNull();
    expect(await tx.select().from(events).where(eq(events.id, eventId))).toHaveLength(1);
    const entry = { targetId: owner.id, targetLabel: null, subjectEmail: owner.email, subjectId: null, reason, changedFields: ['coverage'] };
    expect(await history()).toMatchObject([
      { ...entry, action: 'remove_owner_coverage' },
      { ...entry, action: 'set_owner_coverage' },
      { ...entry, action: 'set_owner_coverage' },
    ]);
    expect(await history()).toHaveLength(3);
  });
});

it('rejects malformed coverage and accounts that own nothing without writing', async () => {
  await withRollback(db, async tx => {
    const { leagueId } = await setup(tx);
    await insertLeagueAdmin(tx, leagueId, member.id, 'admin');
    for (const coverage of [undefined, {}, { through: '2027-02-30' }, { through: '' }, { through: null, ownerId: owner.id }]) {
      await response(setCoverage(owner.id, coverage), 400);
    }
    await response(setCoverage(owner.id, { through: null }, { reason: 'typo' }), 400);
    await response(setCoverage('x', { through: null }), 400);
    const missing = randomUUID();
    for (const id of [member.id, other.id, missing]) await response(setCoverage(id, { through: null }), 404);
    expect(await tx.select().from(owner_comps)
      .where(inArray(owner_comps.owner_id, [owner.id, member.id, other.id, missing]))).toEqual([]);
    expect(await history()).toEqual([]);
  });
});

it('does not move coverage to the new owner on transfer', async () => {
  await withRollback(db, async tx => {
    const { leagueId, api, expected } = await setup(tx);
    await response(setCoverage(owner.id, { through: null }));
    const transferred = await response(api.transfer(member.email, expected.name));
    const { leagues }: { leagues: SiteLeagueRow[] } = await response(listLeagues(request('GET', '/leagues')));
    for (const row of [transferred, leagues.find(({ id }) => id === leagueId)]) {
      expect(row).toMatchObject({
        owner: { userId: member.id },
        admins: [{ userId: member.id, role: 'owner' }, { userId: owner.id, role: 'admin' }],
      });
    }
    expect(await ownerRow(member.id)).toMatchObject({ coverage: null, leagues: [{ id: leagueId }] });
    expect(await ownerRow(owner.id)).toBeUndefined();
    expect(await tx.select().from(owner_comps).where(eq(owner_comps.owner_id, owner.id))).toHaveLength(1);
    await response(setCoverage(owner.id, null), 404);
  });
});

it('marks an owner with a live subscription and their leagues, whatever their history', async () => {
  await withRollback(db, async tx => {
    const { leagueId, api, expected } = await setup(tx);
    const second = await seedLeague(tx);
    await insertLeagueAdmin(tx, second.leagueId, owner.id, 'owner');
    const memberLeague = await seedLeague(tx);
    await insertLeagueAdmin(tx, memberLeague.leagueId, member.id, 'owner');
    await insertLeagueAdmin(tx, memberLeague.leagueId, owner.id, 'admin');
    const ids = [leagueId, second.leagueId, memberLeague.leagueId];
    const adminCounts = [1, 1, 2];
    const listed = async () => {
      const { leagues }: { leagues: SiteLeagueRow[] } = await response(listLeagues(request('GET', '/leagues')));
      const { owners }: SiteOwnerList = await response(listOwners(request('GET', '/owners')));
      return ids.map((id, index) => {
        const rows = leagues.filter(row => row.id === id);
        expect(rows).toHaveLength(1);
        expect(rows[0].admins).toHaveLength(adminCounts[index]);
        const ownerRows = owners.filter(row => row.leagues.some(league => league.id === id));
        expect(ownerRows.map(row => row.subscribed)).toEqual([rows[0].subscribed]);
        return rows[0].subscribed;
      });
    };
    const checkout = { owner_id: owner.id, stripe_price_id: 'price' };
    expect(await listed()).toEqual([false, false, false]);
    await tx.insert(owner_subscriptions).values(['active', 'past_due', 'canceled'].map(status => ({
      ...checkout, stripe_session_id: randomUUID(), status, paid_through: '2999-01-01', closed_at: '2026-01-01T00:00:00Z',
    })));
    expect(await listed()).toEqual([false, false, false]);

    const open = randomUUID();
    await tx.insert(owner_subscriptions).values({ ...checkout, stripe_session_id: open });
    for (const [state, subscribed] of [
      [{ status: 'pending' }, false],
      [{ status: 'mismatch' }, false],
      [{ status: 'active' }, true],
      [{ status: 'active', cancels: true }, true],
      [{ status: 'past_due', cancels: false }, true],
      [{ status: 'past_due', cancels: true }, true],
    ] as const) {
      await tx.update(owner_subscriptions).set(state).where(eq(owner_subscriptions.stripe_session_id, open));
      expect(await listed()).toEqual([subscribed, subscribed, false]);
    }

    expect(await response(api.transfer(other.email, expected.name))).toMatchObject({ subscribed: false });
    adminCounts[0] = 2;
    expect(await listed()).toEqual([false, true, false]);
    await tx.update(owner_subscriptions).set({ status: 'canceled', closed_at: '2026-12-01T00:00:00Z' })
      .where(eq(owner_subscriptions.stripe_session_id, open));
    expect(await listed()).toEqual([false, false, false]);
  });
});

it('rolls back coverage when its audit row fails', async () => {
  await withRollback(db, async tx => {
    await setup(tx);
    await expect(setSiteOwnerCoverage(owner.id, {
      coverage: { through: null }, reason: 'invalid' as typeof reason,
    })).rejects.toThrow();
    expect(await tx.select().from(owner_comps).where(eq(owner_comps.owner_id, owner.id))).toEqual([]);
  });
});

it('keeps coverage through league deletion and restore', async () => {
  await withRollback(db, async tx => {
    const { leagueId, api, expected } = await setup(tx);
    const coverage = { through: '2027-03-31' };
    await setSiteOwnerCoverage(owner.id, { coverage, reason });
    await response(api.delete(expected.name));
    const [copy] = await deletedItems([leagueId]);
    await response(restoreApi(copy.id));
    expect(await ownerRow(owner.id)).toMatchObject({ coverage, leagues: [{ id: leagueId }] });
  });
});

async function deletedItems(targetIds: string[]) {
  const { items }: { items: DeletedItem[] } = await response(listDeleted(request('GET', '/deleted')));
  return items.filter(item => targetIds.includes(item.targetId));
}

it.each(['coordinator', 'site admin'])('lists events and a league deleted by a %s, newest first', async path => {
  await withRollback(db, async tx => {
    const { leagueId, api, expected } = await setup(tx);
    const created = await seedEvent(tx, { leagueId, players: 0, status: 'created' });
    const completed = await seedEvent(tx, { leagueId, players: 1, status: 'completed' });
    const before = Date.now();
    const site = path === 'site admin';
    if (!site) signIn(tx, 'aal1', owner);
    for (const { eventId } of [created, completed]) {
      if (site) await response(eventApi(eventId).delete(expectedEvent.event_date));
      else await deleteCoordinatorEvent(eventId);
    }
    if (site) await response(api.delete(expected.name));
    else await deleteCoordinatorLeague(leagueId);
    signIn(tx);

    const items = await deletedItems([created.eventId, completed.eventId, leagueId]);
    const deletedBy = site ? actor.email : owner.email;
    const label = `${expected.name} · ${expectedEvent.event_date}`;
    // Exact objects: nothing else from the copy may reach the browser.
    const common = { id: expect.any(Number), deletedAt: expect.any(String), deletedBy, restored: false };
    expect(items).toEqual([
      { ...common, kind: 'league', targetId: leagueId, label: expected.name },
      { ...common, kind: 'event', targetId: completed.eventId, label },
      { ...common, kind: 'event', targetId: created.eventId, label },
    ]);
    for (const { deletedAt } of items) {
      expect(new Date(deletedAt).toISOString()).toBe(deletedAt);
      expect(Math.abs(Date.parse(deletedAt) - before)).toBeLessThan(60_000);
    }
  });
});

it('keeps one row for an item that came back and was deleted again, and never reads the copy', async () => {
  const queries: string[] = [];
  const loggedDb = _createDbForTests(TEST_DATABASE_URL, { onQuery: query => { queries.push(query); } });
  try {
    await withRollback(loggedDb, async tx => {
      const { leagueId } = await setup(tx);
      const { eventId } = await seedEvent(tx, { leagueId, players: 0 });
      const [event] = await tx.select().from(events).where(eq(events.id, eventId));
      await response(eventApi(eventId).delete(expectedEvent.event_date));
      const [first] = await deletedItems([eventId]);
      await tx.insert(events).values(event);
      expect(await deletedItems([eventId])).toEqual([{ ...first, restored: true }]);

      signIn(tx, 'aal1', owner);
      await deleteCoordinatorEvent(eventId);
      signIn(tx);
      queries.length = 0;
      const items = await deletedItems([eventId]);
      expect(items).toEqual([{ ...first, id: expect.any(Number), deletedAt: expect.any(String), deletedBy: owner.email }]);
      expect(items[0].id).toBeGreaterThan(first.id);
      const reads = queries.filter(query => query.includes('deletion_copies'));
      expect(reads).toHaveLength(1);
      expect(reads[0]).not.toMatch(/\brows\b|\*/);
    });
  } finally {
    await closeDb(loggedDb);
  }
});

it('shows no email once the deleting account is gone', async () => {
  await withRollback(db, async tx => {
    await setup(tx);
    const targetId = randomUUID();
    // app_server may insert only these columns, so Drizzle's insert builder is refused.
    await tx.execute(sql`insert into putting_league.deletion_copies (kind, target_id, deleted_by, label, rows)
      values ('league', ${targetId}, ${randomUUID()}, 'Gone', '{}')`);
    expect(await deletedItems([targetId])).toMatchObject([{ label: 'Gone', deletedBy: null }]);
  });
});

function restoreApi(id: number, overrides = {}) {
  return restore(request('POST', '/deleted/' + id + '/restore', { reason, ...overrides }),
    { params: Promise.resolve({ copyId: String(id) }) });
}

it('rejects stale copies before code conflicts and restores the newest event edits', async () => {
  await withRollback(db, async tx => {
    const { leagueId } = await setup(tx);
    const { eventId, accessCode } = await seedEvent(tx, { leagueId, players: 0, status: 'created' });
    const api = eventApi(eventId);
    await response(api.delete(expectedEvent.event_date));
    const [first] = await deletedItems([eventId]);
    await response(restoreApi(first.id, { accessCodes: { [eventId]: ' AbCd12 ' } }));
    await response(api.patch({ expected: expectedEvent, location: 'New location', reason }));
    await response(api.delete(expectedEvent.event_date));
    const [latest] = await deletedItems([eventId]);
    const replacement = await seedEvent(tx, { leagueId, players: 0 });
    await tx.update(events).set({ access_code: accessCode }).where(eq(events.id, replacement.eventId));
    expect(await response(restoreApi(first.id), 409)).toEqual({ error: expect.stringMatching(/newer/) });
    expect((await history()).filter(r => r.action === 'restore_event')).toMatchObject([
      { targetId: eventId, changedFields: ['access_code'], reason },
    ]);
    await response(restoreApi(latest.id));
    expect(await tx.select().from(events).where(eq(events.id, eventId))).toMatchObject([
      { location: 'New location', access_code: 'abcd12' },
    ]);
    await response(api.delete(expectedEvent.event_date));
    await tx.delete(events).where(eq(events.id, replacement.eventId));
    await restoreCopyTx(tx, first.id);
  });
});

it.each([
  { scenario: 'with the original code available', reuseCode: false },
  { scenario: 'with the original code taken', reuseCode: true },
])('rejects a stale restore after waiting for a coordinator deletion on the event lock $scenario', async ({ reuseCode }) => {
  const seeded = await seedEvent(db, { players: 0, status: 'created' });
  const { eventId, leagueId } = seeded;
  let pending: Promise<Response> | undefined;
  try {
    await insertSiteAdmin(db, actor.id);
    await insertLeagueAdmin(db, leagueId, owner.id, 'owner');
    signIn(db);
    const api = eventApi(eventId);
    await response(api.delete(expectedEvent.event_date));
    const [first] = await deletedItems([eventId]);
    await response(restoreApi(first.id));
    await response(api.patch({ expected: expectedEvent, location: 'New location', reason }));

    await db.transaction(async tx => {
      await lockEvent(tx, eventId);
      const [lock] = await tx.execute<{ classid: number; objid: number }>(sql`
        select classid, objid from pg_locks
        where pid = pg_backend_pid() and locktype = 'advisory' and granted
      `);
      signIn(tx, 'aal1', owner);
      await deleteCoordinatorEvent(eventId);
      if (reuseCode) {
        const replacement = await seedEvent(tx, { leagueId, players: 0 });
        await tx.update(events).set({ access_code: seeded.accessCode }).where(eq(events.id, replacement.eventId));
      }
      signIn(db);
      pending = restoreApi(first.id);
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const waiting = await tx.execute(sql`
          select 1 from pg_locks where locktype = 'advisory' and not granted
            and classid = ${lock.classid} and objid = ${lock.objid} and objsubid = 1
            and pg_backend_pid() = any(pg_blocking_pids(pid))
        `);
        if (waiting.length) return;
      }
      throw new Error('Restore did not wait on the event lock');
    });

    expect(await response(pending!, 409)).toEqual({ error: expect.stringMatching(/newer/) });
    expect(await db.select().from(events).where(eq(events.id, eventId))).toEqual([]);
    expect((await history()).filter(r => r.action === 'restore_event')).toHaveLength(1);
  } finally {
    await pending;
    await cleanupLeague(db, seeded);
    await admin`delete from putting_league.deletion_copies where target_id = ${eventId}`;
    await admin`delete from putting_league.rate_limits where key like ${actor.id + ':site-admin:%'}`;
    await admin`delete from putting_league.site_admins where user_id = ${actor.id}`;
    await admin`delete from putting_league.site_admin_audit where actor_id = ${actor.id}`;
  }
});

it('reports all conflicts without codes and audits only a successful league restore', async () => {
  await withRollback(db, async tx => {
    const { leagueId, api, expected } = await setup(tx);
    const original = await seedEvent(tx, { leagueId, players: 0 });
    await response(api.delete(expected.name));
    const [copy] = await deletedItems([leagueId]);
    const taken = await seedEvent(tx, { players: 0 });
    await tx.update(leagues).set({ name: expected.name }).where(eq(leagues.id, taken.leagueId));
    await tx.update(events).set({ access_code: original.accessCode }).where(eq(events.id, taken.eventId));
    expect(await response(restoreApi(copy.id), 409)).toEqual({
      error: 'Cannot restore this copy', details: [
        { kind: 'league_name_taken', ...expected },
        { kind: 'access_code_taken', eventId: original.eventId, label: expectedEvent.event_date },
      ],
    });
    expect(await getLeagueById(tx, leagueId)).toBeFalsy();
    expect(await history()).toHaveLength(1);
    await response(restoreApi(copy.id, { leagueName: '  ' }), 400);
    for (const code of [' 12345 ', 'a'.repeat(51)]) {
      await response(restoreApi(copy.id, { accessCodes: { [original.eventId]: code } }), 400);
    }
    expect(await response(restoreApi(copy.id, {
      leagueName: 'New ' + expected.name, accessCodes: { [original.eventId]: randomUUID() },
    }))).toEqual({
      kind: 'league', targetId: leagueId, label: expected.name, adminsSkipped: 0, ownerless: false, lendLanes: false,
    });
    expect((await history()).filter(r => r.action === 'restore_league')).toMatchObject([
      { targetId: leagueId, targetLabel: expected.name, changedFields: ['name', 'access_code'], reason },
    ]);
  });
});

it('serializes restores and rechecks the grant after waiting for a revocation', async () => {
  const seeded = await seedEvent(db, { players: 0, status: 'created' });
  const { eventId } = seeded;
  const waiting = Promise.withResolvers<void>();
  const pendingDb = _createDbForTests(TEST_DATABASE_URL, {
    onQuery(query) {
      if (query.includes('pg_advisory_xact_lock')) waiting.resolve();
    },
  });
  try {
    await insertSiteAdmin(db, actor.id);
    await insertSiteAdmin(db, owner.id);
    signIn(db);
    await response(eventApi(eventId).delete(expectedEvent.event_date));
    const [copy] = await deletedItems([eventId]);
    const results = await Promise.all([restoreApi(copy.id), restoreApi(copy.id)]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect(await results.find(r => r.status === 409)!.json()).toEqual({ error: expect.stringMatching(/Already restored/) });
    await response(eventApi(eventId).delete(expectedEvent.event_date));
    const [latest] = await deletedItems([eventId]);
    let pending!: Promise<Response>;
    await db.transaction(async tx => {
      signIn(tx, 'aal2', owner);
      await changeSiteAdmin({ action: 'revoke', userId: actor.id, reason: 'security' });
      signIn(pendingDb);
      pending = restoreApi(latest.id);
      await Promise.race([waiting.promise, pending.then(() => { throw new Error('Restore skipped the site lock'); })]);
    });
    await response(pending, 403);
    signIn(db, 'aal2', owner);
    expect((await history()).filter(r => r.action === 'restore_event')).toHaveLength(1);
  } finally {
    await closeDb(pendingDb);
    await cleanupLeague(db, seeded);
    await admin`delete from putting_league.deletion_copies where target_id = ${eventId}`;
    await admin`delete from putting_league.rate_limits where key like ${actor.id + ':site-admin:%'}`;
    await admin`delete from putting_league.site_admins where user_id in (${actor.id}, ${owner.id})`;
    await admin`delete from putting_league.site_admin_audit where actor_id in (${actor.id}, ${owner.id})`;
  }
});
