import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { PostgresJsPreparedQuery } from 'drizzle-orm/postgres-js';
import { setLeagueOwner } from '@/lib/repositories/site-oversight-repository.db';
import { eq, sql } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import { POST as postSecondChance } from '@/app/api/event/[eventId]/second-chance/route';
import { POST as postNight } from '@/app/api/league/[leagueId]/route';
import { deletion_copies, events, lane_loans, league_admins, owner_comps, owner_nights, owner_subscriptions } from '@/lib/db/schema';
import { lockLeagueHandicap, lockLeagueOwner, type Executor, type Tx } from '@/lib/db/tx';
import { countOwnerNights } from '@/lib/repositories/billing-repository.db';
import { insertSiteAdmin, lockSiteAdministration } from '@/lib/repositories/site-admin-repository.db';
import { getLeagueById, insertLeagueAdmin, lockLeagueForWrite } from '@/lib/repositories/league-repository.db';
import { getLanesForEvent } from '@/lib/repositories/lane-repository.db';
import { getLeaguePlan, getOwnerPlan } from '@/lib/services/billing/plan';
import {
  createEvent, createSecondChanceEvent, deleteEvent, startBracket, updateEventSettingsTx,
} from '@/lib/services/event/event-service';
import { reopenRegistrationDb } from '@/lib/services/event/reopen-registration';
import { deleteSiteLeague } from '@/lib/services/site-admin/oversight';
import { deleteLeague, deleteLeagueTx, lockLeagueForDelete } from '@/lib/services/league/league-service';
import { restoreCopyTx } from '@/lib/services/site-admin/restore';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { buildDeterministicPairings, cleanupLeague, seedBracket, seedEvent, seedLeague } from './db/seed';
import { playOutBracket } from './db/play';
import { testUsers } from './db/users';

const db = createTestDb();
const mockOtherDb = createTestDb(1);
const users = testUsers();
let mockPg: Executor;
let mockViewer: string;
let mockSiteAdmin: boolean;
let owner: string;
let coAdmin: string;
jest.mock('@/lib/services/auth', () => {
  const authorize = async () => ({ pg: mockPg, user: { id: mockViewer }, isSiteAdmin: mockSiteAdmin });
  return {
    authorizeAuthenticated: authorize,
    authorizeLeagueAdmin: async (id: string) => ({
      ...await authorize(), pg: id !== id.toLowerCase() ? mockOtherDb : mockPg,
    }),
    authorizeEventAdmin: authorize,
    authorizeLeagueOwner: authorize,
    authorizeSiteAdmin: authorize,
  };
});
jest.mock('@/lib/services/billing/stripe', () => ({ getStripe: () => null }));
jest.mock('@/lib/middleware/rate-limit', () => ({ withStrictRateLimit: async () => null }));

beforeAll(async () => {
  owner = (await users.create()).id;
  coAdmin = (await users.create()).id;
});
beforeEach(() => {
  mockViewer = owner;
  mockSiteAdmin = false;
  jest.replaceProperty(process, 'env', { ...process.env, BILLING_ENFORCED: 'true' });
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => { await Promise.all([closeDb(db), closeDb(mockOtherDb), users.cleanup()]); });

const code = () => randomUUID().replaceAll('-', '').slice(0, 12);
async function owned<T extends { leagueId: string }>(ex: Executor, seeding: Promise<T>): Promise<T> {
  const seeded = await seeding;
  await insertLeagueAdmin(ex, seeded.leagueId, owner, 'owner');
  return seeded;
}
const night = (event_date = '2027-01-01') => ({
  access_code: code(), event_date, location: null, lane_count: 2,
  putt_distance_ft: 25, qualification_round_enabled: false, bracket_frame_count: 5, qualification_frame_count: 5,
});
const main = (league_id: string) => createEvent({ league_id, ...night() });
const denied = { name: 'ConflictError', details: { code: 'coverage_required', reason: 'plan_needed', latestDate: null } };
const later = { event_date: '2027-02-01' };

const utcDay = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const subscribe = (tx: Tx, owner_id: string, state: Partial<typeof owner_subscriptions.$inferInsert> = {}) =>
  tx.insert(owner_subscriptions).values({
    owner_id, stripe_session_id: randomUUID(), stripe_price_id: 'price', stripe_customer_id: 'cus',
    stripe_subscription_id: randomUUID(), status: 'active', paid_through: utcDay(20), ...state,
  });

const post = (body: object) =>
  new NextRequest('http://localhost/api', { method: 'POST', body: JSON.stringify(body) });
const requestNight = (leagueId: string, event_date: string) =>
  postNight(post(night(event_date)), { params: { leagueId } });
const requestSecondChance = (eventId: string, event_date: string) =>
  postSecondChance(post({ event_date, access_code: code() }), { params: Promise.resolve({ eventId }) });

async function transferOwner(tx: Tx, leagueId: string, userId: string) {
  await lockSiteAdministration(tx);
  await lockLeagueForWrite(tx, leagueId);
  await lockLeagueOwner(tx, leagueId);
  await setLeagueOwner(tx, leagueId, userId);
}

async function restore(tx: Tx, id: string) {
  const [copy] = await tx.select().from(deletion_copies).where(eq(deletion_copies.target_id, id));
  await restoreCopyTx(tx, copy.id);
}

it('records nothing with enforcement off', () =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId } = await owned(tx, seedLeague(tx));
    process.env.BILLING_ENFORCED = 'false';
    const event = await main(leagueId);
    expect(await tx.select().from(owner_nights).where(eq(owner_nights.event_id, event.id))).toEqual([]);
  }));

it.each([1, 2])('counts %i complimentary nights after coverage expires', count =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId } = await owned(tx, seedLeague(tx));
    await tx.insert(owner_comps).values({ owner_id: owner, covered_through: '2999-01-01' });
    for (let i = 0; i < count; i++) await main(leagueId);
    const records = () => tx.select().from(owner_nights).where(eq(owner_nights.owner_id, owner));
    expect((await records()).map(row => row.covered_by)).toEqual(Array(count).fill('complimentary'));
    expect(await countOwnerNights(tx, owner)).toBe(count);
    await tx.update(owner_comps).set({ covered_through: '2020-01-01' }).where(eq(owner_comps.owner_id, owner));
    if (count === 1) {
      const extra = await main(leagueId);
      expect(await records()).toContainEqual(expect.objectContaining({ event_id: extra.id, covered_by: 'free' }));
    }
    await expect(main(leagueId)).rejects.toMatchObject(denied);
    expect(await records()).toHaveLength(2);
  }));

it('reclaims a restored complimentary night even above two', () =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId } = await owned(tx, seedLeague(tx));
    await tx.insert(owner_comps).values({ owner_id: owner });
    const first = await main(leagueId);
    await tx.delete(owner_comps).where(eq(owner_comps.owner_id, owner));
    const second = await main(leagueId);
    await expect(main(leagueId)).rejects.toMatchObject(denied);
    expect(await tx.select().from(events).where(eq(events.league_id, leagueId))).toHaveLength(2);
    await deleteEvent(first.id);
    expect(await countOwnerNights(tx, owner)).toBe(1);
    await main(leagueId);
    await restore(tx, first.id);
    expect(await tx.select().from(owner_nights).where(eq(owner_nights.event_id, first.id)))
      .toMatchObject([{ covered_by: 'complimentary', released_at: null }]);
    await updateEventSettingsTx(tx, second.id, { status: 'pre-bracket' });
    await deleteEvent(second.id);
    expect(await countOwnerNights(tx, owner)).toBe(3);
  }));

it('covers existing and later leagues only while the covered owner owns them', () =>
  withRollback(db, async tx => {
    mockPg = tx;
    const first = await owned(tx, seedLeague(tx));
    const second = await owned(tx, seedLeague(tx));
    await tx.insert(owner_comps).values({ owner_id: owner });
    const later = await owned(tx, seedLeague(tx));
    for (const { leagueId } of [first, second, later]) await main(leagueId);
    await transferOwner(tx, first.leagueId, coAdmin);
    await main(first.leagueId);
    await main(second.leagueId);
    expect(await countOwnerNights(tx, owner)).toBe(4);
    expect(await countOwnerNights(tx, coAdmin)).toBe(1);
  }));

it('sends plan details only to the owner, and nothing while limits are off', () =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId } = await owned(tx, seedLeague(tx));
    await insertLeagueAdmin(tx, leagueId, coAdmin, 'admin');
    const siteAdmin = randomUUID();
    const planFor = (viewer: string) => {
      mockViewer = viewer;
      mockSiteAdmin = viewer === siteAdmin;
      return getLeaguePlan(leagueId);
    };
    const expectPlan = async (blocked: 'plan' | null, coverage: object) => {
      const utcToday = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/);
      expect(await planFor(owner)).toEqual({ blocked, own: { ...coverage, utcToday } });
      for (const viewer of [coAdmin, siteAdmin]) expect(await planFor(viewer)).toEqual({ blocked, own: null });
    };
    for (const used of [0, 1]) {
      await expectPlan(null, { comp: null, paid: null, used });
      mockViewer = coAdmin;
      mockSiteAdmin = false;
      await main(leagueId);
    }
    await expectPlan('plan', { comp: null, paid: null, used: 2 });
    await expect(main(leagueId)).rejects.toMatchObject(denied);
    await tx.insert(owner_comps).values({ owner_id: owner, covered_through: '2999-01-01' });
    await expectPlan(null, { comp: { through: '2999-01-01' }, paid: null, used: 2 });
    await main(leagueId);
    await tx.delete(owner_comps).where(eq(owner_comps.owner_id, owner));
    await subscribe(tx, owner, { paid_through: utcDay(5), cancels: true });
    await expectPlan(null, { comp: null, paid: { state: 'ending', through: utcDay(5) }, used: 3 });
    await tx.update(league_admins).set({ role: 'admin' }).where(eq(league_admins.league_id, leagueId));
    expect(await planFor(owner)).toEqual({ blocked: 'no_owner', own: null });
    delete process.env.BILLING_ENFORCED;
    expect(await planFor(owner)).toBeNull();
  }));

it('gives My Leagues only the caller’s own plan, and only if they own a league', () =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId } = await owned(tx, seedLeague(tx));
    const { leagueId: second } = await owned(tx, seedLeague(tx));
    await insertLeagueAdmin(tx, leagueId, coAdmin, 'admin');
    await tx.insert(owner_comps).values({ owner_id: coAdmin, covered_through: null });
    await main(second);
    const utcToday = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/);
    const planAs = (viewer: string, siteAdmin = false) => {
      mockViewer = viewer;
      mockSiteAdmin = siteAdmin;
      return getOwnerPlan();
    };
    const rest = { utcToday, enforced: true, ownsLeague: true, billing: null, canSubscribe: false, price: null };
    for (const siteAdmin of [false, true]) {
      expect(await planAs(owner, siteAdmin)).toEqual({ comp: null, paid: null, used: 1, ...rest });
      expect(await planAs(coAdmin, siteAdmin)).toBeNull();
    }
    await transferOwner(tx, leagueId, coAdmin);
    expect(await planAs(coAdmin)).toEqual({ comp: { through: null }, paid: null, used: 0, ...rest });
    expect(await planAs(owner)).toMatchObject({ ownsLeague: true });
    await subscribe(tx, owner, { paid_through: utcDay(5) });
    await transferOwner(tx, second, coAdmin);
    const former = { ownsLeague: false, billing: 'renewing', canSubscribe: false };
    expect(await planAs(owner)).toMatchObject({ enforced: true, ...former });
    delete process.env.BILLING_ENFORCED;
    expect(await planAs(owner)).toMatchObject({ enforced: false, ...former });
    expect(await planAs(coAdmin)).toBeNull();
  }));

it.each([
  ['co-admin', '2020-01-01', {
    error: 'You can’t add this night. The league owner’s plan doesn’t cover it. Ask them to update it.',
    details: { code: 'coverage_required', reason: 'plan_needed', latestDate: null },
  }],
  ['co-admin', '2999-01-01', {
    error: 'New nights here are covered through Jan 1, 2999. Choose an earlier date.',
    details: { code: 'coverage_required', reason: 'date_out_of_range', latestDate: '2999-01-01' },
  }],
  ['site admin', '2020-01-01', {
    error: 'You can’t add this night. The league owner’s plan doesn’t cover it. Ask them to update it.',
    details: { code: 'coverage_required', reason: 'plan_needed', latestDate: null },
  }],
  ['site admin', '2999-01-01', {
    error: 'New nights here are covered through Jan 1, 2999. Choose an earlier date.',
    details: { code: 'coverage_required', reason: 'date_out_of_range', latestDate: '2999-01-01' },
  }],
])('tells a %s only why both endpoints refuse a night past coverage through %s', (viewer, covered_through, refusal) =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId, eventId } = await owned(tx, seedBracket(tx, { teams: 4 }));
    await insertLeagueAdmin(tx, leagueId, coAdmin, 'admin');
    await main(leagueId);
    await main(leagueId);
    await tx.insert(owner_comps).values({ owner_id: owner, covered_through });
    mockSiteAdmin = viewer === 'site admin';
    mockViewer = mockSiteAdmin ? randomUUID() : coAdmin;
    const event_date = '2999-01-02';
    for (const response of [
      await requestNight(leagueId, event_date),
      await requestSecondChance(eventId, event_date),
    ]) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(refusal);
    }
  }));

it.each([1, 2])('covers %i paid nights across two leagues and counts them once paid time ends', count =>
  withRollback(db, async tx => {
    mockPg = tx;
    const first = await owned(tx, seedBracket(tx, { teams: 4 }));
    const second = await owned(tx, seedBracket(tx, { teams: 4 }));
    await subscribe(tx, owner);
    const lastDate = utcDay(51);
    const coveredBy = async () =>
      (await tx.select().from(owner_nights).where(eq(owner_nights.owner_id, owner))).map(row => row.covered_by).sort();
    const expectRefused = async (event_date: string, reason: string, latestDate: string | null) => {
      for (const response of [
        await requestNight(first.leagueId, event_date), await requestSecondChance(first.eventId, event_date),
      ]) {
        expect(response.status).toBe(409);
        expect((await response.json()).details).toEqual({ code: 'coverage_required', reason, latestDate });
      }
    };

    expect((await requestSecondChance(second.eventId, lastDate)).ok).toBe(true);
    if (count === 2) {
      expect((await requestNight(first.leagueId, lastDate)).ok).toBe(true);
      await expectRefused(utcDay(52), 'date_out_of_range', lastDate);
    }
    expect(await coveredBy()).toEqual(Array(count).fill('paid'));

    await tx.update(owner_subscriptions)
      .set({ status: 'canceled', closed_at: new Date().toISOString(), paid_through: utcDay(-2) })
      .where(eq(owner_subscriptions.owner_id, owner));
    if (count === 1) {
      expect((await requestNight(second.leagueId, lastDate)).ok).toBe(true);
      expect(await coveredBy()).toEqual(['free', 'paid']);
    }
    await expectRefused(lastDate, 'plan_needed', null);
    await expectRefused(utcDay(-3), 'plan_needed', null);
    expect(await countOwnerNights(tx, owner)).toBe(2);
  }));

it('uses only the new owner’s plan after a transfer', () =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId } = await owned(tx, seedLeague(tx));
    const { leagueId: kept } = await owned(tx, seedLeague(tx));
    await subscribe(tx, owner);
    const create = (league_id: string) => createEvent({ league_id, ...night(utcDay(1)) });
    const coveredBy = async (eventId: string) =>
      (await tx.select().from(owner_nights).where(eq(owner_nights.event_id, eventId)))[0];
    await transferOwner(tx, leagueId, coAdmin);
    expect(await coveredBy((await create(leagueId)).id)).toMatchObject({ owner_id: coAdmin, covered_by: 'free' });
    expect(await coveredBy((await create(kept)).id)).toMatchObject({ owner_id: owner, covered_by: 'paid' });
    await create(leagueId);
    await expect(create(leagueId)).rejects.toMatchObject(denied);
    await subscribe(tx, coAdmin);
    expect(await coveredBy((await create(leagueId)).id)).toMatchObject({ owner_id: coAdmin, covered_by: 'paid' });
  }));

it.each(['owner', 'site admin'])('returns only unstarted nights on league deletion by the %s and reclaims them on restore', actor =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId } = await owned(tx, seedLeague(tx));
    const played = await main(leagueId);
    await tx.update(events).set({ status: 'completed' }).where(eq(events.id, played.id));
    await tx.insert(owner_comps).values({ owner_id: owner });
    const unstarted = await main(leagueId);
    await transferOwner(tx, leagueId, coAdmin);
    const started = await main(leagueId);
    await tx.update(events).set({ status: 'pre-bracket' }).where(eq(events.id, started.id));
    await main(leagueId);
    mockViewer = coAdmin;

    if (actor === 'owner') {
      await deleteLeague(leagueId);
    } else {
      mockViewer = owner;
      mockSiteAdmin = true;
      await insertSiteAdmin(tx, mockViewer);
      const league = await getLeagueById(tx, leagueId);
      await deleteSiteLeague(leagueId, { confirmName: league!.name, reason: 'organizer_request' });
    }

    const usage = await tx.select().from(owner_nights).where(eq(owner_nights.owner_id, owner));
    expect(usage).toEqual(expect.arrayContaining([
      expect.objectContaining({ event_id: played.id, released_at: null }),
      expect.objectContaining({ event_id: unstarted.id, released_at: expect.anything() }),
    ]));
    for (const id of [owner, coAdmin]) expect(await countOwnerNights(tx, id)).toBe(1);
    await restore(tx, leagueId);
    expect(await countOwnerNights(tx, coAdmin)).toBe(2);
    expect(await countOwnerNights(tx, owner)).toBe(2);
  }));

it('reclaims a released night when restoring an older league copy', () =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId } = await owned(tx, seedLeague(tx));
    const night = await main(leagueId);
    const actor = randomUUID();
    await deleteLeagueTx(tx, await lockLeagueForDelete(tx, leagueId), actor);
    const [older] = await tx.select().from(deletion_copies).where(eq(deletion_copies.target_id, leagueId));
    await restoreCopyTx(tx, older.id);
    await deleteEvent(night.id);
    expect(await countOwnerNights(tx, owner)).toBe(0);
    await deleteLeagueTx(tx, await lockLeagueForDelete(tx, leagueId), actor);
    await restoreCopyTx(tx, older.id);
    expect(await countOwnerNights(tx, owner)).toBe(1);
  }));

it('rolls back a different-date child and its lane loan but includes the same date', () =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId, eventId } = await owned(tx, seedBracket(tx, { teams: 4, laneCount: 4 }));
    await main(leagueId);
    await main(leagueId);
    const [lane] = await getLanesForEvent(tx, eventId);
    const input = { access_code: code(), lane_ids: [lane.id] };
    await expect(createSecondChanceEvent(eventId, { ...input, ...later })).rejects.toMatchObject(denied);
    expect(await tx.select().from(lane_loans).where(eq(lane_loans.from_event_id, eventId))).toHaveLength(0);
    await createSecondChanceEvent(eventId, input);
    expect(await countOwnerNights(tx, owner)).toBe(2);
  }));

it.each(['child', 'parent'])('returns and reclaims a different-date night via the %s', target =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId, eventId } = await owned(tx, seedBracket(tx, { teams: 4 }));
    await main(leagueId);
    const child = await createSecondChanceEvent(eventId, { ...later, access_code: code() });
    expect(await countOwnerNights(tx, owner)).toBe(2);
    const id = target === 'child' ? child.id : eventId;
    await deleteEvent(id);
    expect(await countOwnerNights(tx, owner)).toBe(1);
    await restore(tx, id);
    expect(await countOwnerNights(tx, owner)).toBe(2);
  }));

it('checks bracket status and eligibility before coverage', () =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { eventId } = await owned(tx, seedEvent(tx, { players: 0 }));
    const child = () => createSecondChanceEvent(eventId, { ...later, access_code: code() });
    await expect(child()).rejects.toThrow('once bracket play has started');
    await tx.update(events).set({ status: 'completed' }).where(eq(events.id, eventId));
    await expect(child()).rejects.toThrow('No players are eligible');
    expect(await countOwnerNights(tx, owner)).toBe(0);
  }));

it('allows registration, play, reopening and completion without coverage', () =>
  withRollback(db, async tx => {
    mockPg = tx;
    const event = await owned(tx, seedEvent(tx, { players: 8, status: 'created' }));
    await main(event.leagueId);
    await main(event.leagueId);
    const { poolAssignments, teamPairings } = buildDeterministicPairings(event);
    const start = () => startBracket(tx, event.eventId, poolAssignments, teamPairings);
    await updateEventSettingsTx(tx, event.eventId, { status: 'pre-bracket' });
    await start();
    await reopenRegistrationDb(tx, event.eventId, { keepTeams: false });
    await start();
    await playOutBracket(tx, event.eventId, () => 'opponent1');
    await updateEventSettingsTx(tx, event.eventId, { status: 'completed' });
    expect(await countOwnerNights(tx, owner)).toBe(2);
  }));

it('refuses new nights without an owner but includes a same-date second chance', () =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId, eventId } = await seedBracket(tx, { teams: 4 });
    await tx.insert(owner_comps).values({ owner_id: owner });
    const missing = { name: 'ConflictError', details: { ...denied.details, reason: 'no_owner' } };
    await expect(main(leagueId)).rejects.toMatchObject(missing);
    await expect(createSecondChanceEvent(eventId, { ...later, access_code: code() })).rejects.toMatchObject(missing);
    expect(await tx.select().from(events).where(eq(events.league_id, leagueId))).toHaveLength(1);
    await createSecondChanceEvent(eventId, { access_code: code() });
  }));

it('returns and reclaims a transferred night only for the original owner', () =>
  withRollback(db, async tx => {
    mockPg = tx;
    const { leagueId } = await owned(tx, seedLeague(tx));
    const event = await main(leagueId);
    await transferOwner(tx, leagueId, coAdmin);
    await deleteEvent(event.id);
    expect(await countOwnerNights(tx, owner)).toBe(0);
    await restore(tx, event.id);
    expect(await countOwnerNights(tx, owner)).toBe(1);
    expect(await countOwnerNights(tx, coAdmin)).toBe(0);
  }));

describe('concurrent ownership and deletion', () => {
  const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
  let third: string;
  beforeAll(async () => {
    third = (await users.create()).id;
  });
  let leagueId: string;
  let other: string;
  beforeEach(async () => {
    mockPg = db;
    leagueId = (await owned(db, seedLeague(db))).leagueId;
    other = (await owned(db, seedLeague(db))).leagueId;
  });
  afterEach(async () => {
    await admin`delete from putting_league.deletion_copies where deleted_by in (${owner}, ${coAdmin})`;
    await admin`delete from putting_league.owner_comps where owner_id = ${owner}`;
    await admin`delete from putting_league.owner_nights where owner_id in (${owner}, ${coAdmin}, ${third})`;
    for (const id of [leagueId, other]) await cleanupLeague(db, { leagueId: id });
  });
  afterAll(() => admin.end());

  async function waitForBlock(tx: Tx) {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      if ((await tx.execute(sql`select 1 from pg_locks where not granted
        and pg_backend_pid() = any(pg_blocking_pids(pid))`)).length) return;
    }
    throw new Error('Expected a blocked connection');
  }

  it('records concurrent nights across leagues under open-ended coverage beyond the limit', async () => {
    await db.insert(owner_comps).values({ owner_id: owner });
    await main(leagueId);
    await main(other);
    await Promise.all([main(leagueId), main(other.toUpperCase())]);
    expect(await countOwnerNights(db, owner)).toBe(4);
  });

  it.each([false, true])('serializes the last free night (different leagues %s)', async different => {
    await main(leagueId);
    const results = await Promise.allSettled([main(leagueId), main((different ? other : leagueId).toUpperCase())]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(r => r.status === 'rejected')?.reason).toMatchObject(denied);
    expect(await countOwnerNights(db, owner)).toBe(2);
  });

  it('lets a different owner create while the first holds the plan lock', async () => {
    await db.transaction(tx => transferOwner(tx, other, coAdmin));
    await db.transaction(async tx => {
      mockPg = tx;
      await main(leagueId);
      await mockOtherDb.transaction(async second => {
        await second.execute(sql`set local lock_timeout = '2s'`);
        mockPg = second;
        await main(other);
      });
    });
  });

  it('reads coverage and usage for the owner resolved before a transfer', async () => {
    await main(leagueId);
    await db.insert(owner_comps).values({ owner_id: owner });
    const execute = PostgresJsPreparedQuery.prototype.execute;
    jest.spyOn(PostgresJsPreparedQuery.prototype, 'execute').mockImplementation(async function (this: typeof PostgresJsPreparedQuery.prototype) {
      if (this.getQuery().sql.includes('from "putting_league"."owner_comps"')) {
        await mockOtherDb.transaction(tx => transferOwner(tx, leagueId, coAdmin));
      }
      return execute.call(this);
    });
    expect((await getLeaguePlan(leagueId))?.own).toMatchObject({ used: 1, comp: { through: null } });
    expect((await getLeaguePlan(leagueId))?.own).toBeNull();
  });

  it('charges the new owner after waiting for a transfer', async () => {
    let create!: ReturnType<typeof main>;
    await mockOtherDb.transaction(async tx => {
      await transferOwner(tx, leagueId.toUpperCase(), coAdmin);
      create = main(leagueId);
      await waitForBlock(tx);
    });
    await create;
    expect(await countOwnerNights(db, coAdmin)).toBe(1);
  });

  it('charges the latest owner after two successive transfers during a create', async () => {
    let create!: ReturnType<typeof main>;
    await db.transaction(async blocker => {
      await lockLeagueHandicap(blocker, leagueId);
      create = main(leagueId);
      await waitForBlock(blocker);
      await mockOtherDb.transaction(tx => transferOwner(tx, leagueId, coAdmin));
      await mockOtherDb.transaction(tx => transferOwner(tx, leagueId, third));
    });
    await create;
    expect(await countOwnerNights(db, third)).toBe(1);
  });

  it('does not deadlock when a second transfer returns ownership to the first owner', async () => {
    let back!: Promise<void>;
    await db.transaction(async creator => {
      mockPg = creator;
      let create!: ReturnType<typeof main>;
      await mockOtherDb.transaction(async tx => {
        await transferOwner(tx, leagueId, coAdmin);
        create = main(leagueId);
        await waitForBlock(tx);
      });
      back = mockOtherDb.transaction(tx => transferOwner(tx, leagueId, owner));
      await create;
      await waitForBlock(creator);
    });
    await back;
    expect(await countOwnerNights(db, coAdmin)).toBe(1);
    expect(await countOwnerNights(db, owner)).toBe(0);
  });

  it('keeps the charge with the original owner when the transfer waits', async () => {
    let transfer!: Promise<void>;
    await db.transaction(async tx => {
      mockPg = tx;
      await main(leagueId);
      transfer = mockOtherDb.transaction(otherTx => transferOwner(otherTx, leagueId, coAdmin));
      await waitForBlock(tx);
    });
    await transfer;
    expect(await countOwnerNights(db, owner)).toBe(1);
  });

  it.each(['create', 'restore'])('rejects a league deletion waiting behind %s', async action => {
    const deleted = action === 'restore' ? await main(leagueId) : null;
    if (deleted) await deleteEvent(deleted.id);
    let deletion!: Promise<void>;
    const id = await db.transaction(async tx => {
      mockPg = tx;
      if (deleted) await restore(tx, deleted.id);
      const id = deleted?.id ?? (await main(leagueId)).id;
      mockPg = mockOtherDb;
      deletion = deleteLeague(leagueId);
      await waitForBlock(tx);
      return id;
    });
    await expect(deletion).rejects.toMatchObject({ name: 'ConflictError', message: expect.stringMatching(/League events changed/) });
    expect(await db.select().from(events).where(eq(events.id, id))).toHaveLength(1);
    expect(await countOwnerNights(db, owner)).toBe(1);
  });

  it.each(['create', 'restore'])('leaves no charge when %s waits behind deletion', async action => {
    const deleted = action === 'restore' ? await main(leagueId) : null;
    if (deleted) await deleteEvent(deleted.id);
    let pending!: Promise<unknown>;
    await db.transaction(async tx => {
      mockPg = tx;
      await deleteLeague(leagueId);
      mockPg = mockOtherDb;
      pending = deleted ? mockOtherDb.transaction(t => restore(t, deleted.id)) : main(leagueId);
      await waitForBlock(tx);
    });
    if (deleted) await expect(pending).rejects.toMatchObject({ name: 'ConflictError' });
    else await expect(pending).rejects.toMatchObject({ cause: { code: '23503' } });
    expect(await db.select().from(events).where(eq(events.league_id, leagueId))).toHaveLength(0);
    expect(await countOwnerNights(db, owner)).toBe(0);
  });
});
