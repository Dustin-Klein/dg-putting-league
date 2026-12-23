import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { POST } from '@/app/api/billing/portal/route';
import { lockLeagueOwner, withTransaction, type Executor } from '@/lib/db/tx';
import { UnauthorizedError } from '@/lib/errors';
import { findBySessionId, insertSubscription } from '@/lib/repositories/billing-repository.db';
import { insertLeagueAdmin, lockLeagueForWrite, ownsAnyLeague } from '@/lib/repositories/league-repository.db';
import { lockSiteAdministration } from '@/lib/repositories/site-admin-repository.db';
import { setLeagueOwner } from '@/lib/repositories/site-oversight-repository.db';
import { getStripe } from '@/lib/services/billing/stripe';
import { deleteLeague } from '@/lib/services/league/league-service';
import { startFakeStripe } from './db/fake-stripe';
import { closeDb, createTestDb } from './db/harness';
import { cleanupLeague, seedLeague } from './db/seed';
import { testUsers } from './db/users';

jest.mock('@/lib/services/billing/stripe', () => ({ getStripe: jest.fn() }));
jest.mock('@/lib/services/auth', () => {
  const authorize = async () => {
    if (!mockViewer) throw new UnauthorizedError();
    return { pg: mockPg, user: { id: mockViewer }, isSiteAdmin: false };
  };
  return { authorizeAuthenticated: authorize, authorizeLeagueOwner: authorize };
});

const db = createTestDb();
const mockPg: Executor = db;
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  { max: 1, onnotice: () => {} });
const users = testUsers();
const owners: string[] = [];
const leagueIds: string[] = [];
const price = 'price_original';
let mockViewer: string | null;
let fake: Awaited<ReturnType<typeof startFakeStripe>>;

beforeAll(() => { Object.assign(globalThis, { __appDb: db }); });
beforeEach(async () => {
  jest.replaceProperty(process, 'env', { ...process.env, BILLING_ENFORCED: undefined });
  fake = await startFakeStripe();
  jest.mocked(getStripe).mockReturnValue({ client: fake.client, priceId: 'price_new', webhookSecret: 'whsec_fake' });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockViewer = await account();
});
afterEach(async () => {
  jest.restoreAllMocks();
  await fake.close();
});
afterAll(async () => {
  for (const leagueId of leagueIds) await cleanupLeague(db, { leagueId });
  if (leagueIds.length) await admin`delete from putting_league.deletion_copies where target_id in ${admin(leagueIds)}`;
  if (owners.length) await admin`delete from putting_league.owner_subscriptions where owner_id in ${admin(owners)}`;
  await users.cleanup();
  await Promise.all([admin.end(), closeDb(db)]);
});

async function account() {
  const { id } = await users.create();
  owners.push(id);
  return id;
}

async function league(owner: string) {
  const { leagueId } = await seedLeague(db);
  leagueIds.push(leagueId);
  await insertLeagueAdmin(db, leagueId, owner, 'owner');
  return leagueId;
}

/** A Checkout with no webhook delivered. */
async function checkout(owner: string, paid = true) {
  const key = randomUUID();
  const ids = { session: 'cs_' + key, sub: 'sub_' + key, customer: 'cus_' + key };
  await insertSubscription(db, { owner_id: owner, stripe_session_id: ids.session, stripe_price_id: price });
  const session = {
    id: ids.session, status: paid ? 'complete' : 'open',
    subscription: paid ? ids.sub : null, customer: paid ? ids.customer : null,
  };
  const sub = {
    id: ids.sub, customer: ids.customer, status: 'active', cancel_at_period_end: false, cancel_at: null,
    items: { has_more: false, data: [{ price: { id: price } }] },
  };
  fake.sessions.set(session.id, session);
  if (paid) {
    fake.subscriptions.set(sub.id, sub);
    fake.invoices.set('in_' + key, {
      id: 'in_' + key, status: 'paid', parent: { subscription_details: { subscription: sub.id } },
    });
    fake.lines.set('in_' + key, [{
      id: 'il_' + key, period: { end: Date.parse('2027-02-01') / 1000 },
      parent: { subscription_item_details: { subscription: sub.id, proration: false } },
      pricing: { price_details: { price } },
    }]);
  }
  return { session, sub, customer: ids.customer, saved: () => findBySessionId(db, ids.session) };
}

async function open(headers: Record<string, string> = { origin: 'https://league.test' }) {
  const response = await POST(new Request('https://league.test/api/billing/portal', {
    method: 'POST', headers: { host: 'league.test', 'x-forwarded-for': randomUUID(), ...headers },
  }));
  return { status: response.status, body: await response.json() };
}

async function expectPortal(customer: string) {
  const { status, body } = await open();
  expect(status).toBe(200);
  const portal = [...fake.portals.values()].at(-1);
  expect(portal).toMatchObject({ customer, return_url: 'https://league.test/admin/leagues?portal=done#plan' });
  expect(body).toEqual({ url: portal!.url });
}

async function expectRefusal(message: RegExp) {
  const { status, body } = await open();
  expect({ status, body }).toEqual({ status: 409, body: { error: expect.stringMatching(message) } });
  expect(fake.portals.size).toBe(0);
}

const paidRow = (customer: string) => ({ stripe_customer_id: customer, status: 'active', paid_through: '2027-02-01' });

it('opens for an owner whose webhooks never arrived', async () => {
  await league(mockViewer!);
  const { customer, saved } = await checkout(mockViewer!);
  await expectPortal(customer);
  expect(await saved()).toMatchObject(paidRow(customer));
});

it.each(['transferring', 'deleting'])('opens after %s the only league, with every webhook withheld', async change => {
  const payer = mockViewer!;
  const leagueId = await league(payer);
  const { customer, saved } = await checkout(payer);
  if (change === 'deleting') await deleteLeague(leagueId);
  else {
    const next = await account();
    await withTransaction(db, async tx => {
      await lockSiteAdministration(tx);
      await lockLeagueForWrite(tx, leagueId);
      await lockLeagueOwner(tx, leagueId);
      await setLeagueOwner(tx, leagueId, next);
    });
  }
  expect(await ownsAnyLeague(db, payer)).toBe(false);
  await expectPortal(customer);
  expect(await saved()).toMatchObject(paidRow(customer));
});

it("refuses a co-admin with no plan, without touching the owner's", async () => {
  const owner = mockViewer!;
  const leagueId = await league(owner);
  const { saved } = await checkout(owner);
  mockViewer = await account();
  await insertLeagueAdmin(db, leagueId, mockViewer, 'admin');
  await expectRefusal(/active subscription/);
  expect(await saved()).toMatchObject({ version: 0, stripe_customer_id: null });
  expect(fake.calls).toEqual([]);
});

it('explains an unpaid Checkout, then an expired one', async () => {
  const { session, saved } = await checkout(mockViewer!, false);
  await expectRefusal(/haven't been charged/);
  session.status = 'expired';
  await expectRefusal(/active subscription/);
  expect((await saved())!.closed_at).not.toBeNull();
  await expectRefusal(/active subscription/);
});

it('refuses a subscription that just ended', async () => {
  const { sub, saved } = await checkout(mockViewer!);
  sub.status = 'canceled';
  await expectRefusal(/active subscription/);
  expect(await saved()).toMatchObject({ status: 'canceled', paid_through: '2027-02-01', closed_at: expect.any(String) });
});

it('opens for a mismatch so it can be cancelled', async () => {
  const { sub, customer, saved } = await checkout(mockViewer!);
  sub.items.data[0].price.id = 'price_other';
  await expectPortal(customer);
  expect(await saved()).toMatchObject({ status: 'mismatch', paid_through: null });
});

it('opens while invoices cannot be read', async () => {
  const { customer, saved } = await checkout(mockViewer!);
  fake.respond = async ({ path }, reply) => path.startsWith('/v1/invoices')
    ? { status: 400, body: { error: { message: 'Unavailable' } } } : reply;
  await expectPortal(customer);
  expect(await saved()).toMatchObject({ status: 'active', stripe_customer_id: customer, paid_through: null });
});

it('gives no portal when the subscription cannot be read', async () => {
  await checkout(mockViewer!);
  fake.respond = async ({ path }, reply) => path.startsWith('/v1/subscriptions')
    ? { status: 400, body: { error: { message: 'Unavailable' } } } : reply;
  expect((await open()).status).toBe(500);
  expect(fake.portals.size).toBe(0);
});

it('rejects signed-out and cross-site requests', async () => {
  await checkout(mockViewer!);
  expect((await open({ origin: 'https://evil.test' })).status).toBe(403);
  expect((await open({})).status).toBe(403);
  mockViewer = null;
  expect((await open()).status).toBe(401);
  expect(fake.calls).toEqual([]);
});

it('limits repeated requests', async () => {
  const caller = { origin: 'https://league.test', 'x-forwarded-for': randomUUID() };
  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await open(caller)).status);
  expect(statuses).toEqual([...Array(10).fill(409), 429]);
});
