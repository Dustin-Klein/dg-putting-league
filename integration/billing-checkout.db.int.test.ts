import { NextResponse } from 'next/server';
import { PostgresJsPreparedQuery } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { POST } from '@/app/api/billing/checkout/route';
import { lockOwnerPlan } from '@/lib/db/tx';
import { UnauthorizedError } from '@/lib/errors';
import { withStrictRateLimit } from '@/lib/middleware/rate-limit';
import { getOpenSubscription, listOwnerSubscriptions } from '@/lib/repositories/billing-repository.db';
import { insertLeagueAdmin } from '@/lib/repositories/league-repository.db';
import { getStripe } from '@/lib/services/billing/stripe';
import { startFakeStripe } from './db/fake-stripe';
import { closeDb, createTestDb } from './db/harness';
import { cleanupLeague, seedLeague } from './db/seed';
import { testUsers } from './db/users';

const mockDb = createTestDb();
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  { onnotice: () => {} });
const users = testUsers();
let owner: string;
let league: { leagueId: string };
let mockViewer: string;
let mockSiteAdmin: boolean;
let fake: Awaited<ReturnType<typeof startFakeStripe>>;
const price = 'price_test';
const origin = 'https://league.test';

jest.mock('@/lib/services/auth', () => ({
  authorizeAuthenticated: async () => {
    if (!mockViewer) throw new UnauthorizedError();
    return { user: { id: mockViewer }, pg: mockDb, isSiteAdmin: mockSiteAdmin };
  },
}));
jest.mock('@/lib/middleware/rate-limit', () => ({ withStrictRateLimit: jest.fn() }));
jest.mock('@/lib/services/billing/stripe', () => ({ getStripe: jest.fn() }));

beforeEach(async () => {
  jest.replaceProperty(process, 'env', { ...process.env, BILLING_ENFORCED: 'true' });
  fake = await startFakeStripe();
  jest.mocked(getStripe).mockReturnValue({ client: fake.client, priceId: price, webhookSecret: 'whsec_fake' });
  owner = mockViewer = (await users.create()).id;
  mockSiteAdmin = false;
  league = await seedLeague(mockDb);
  await insertLeagueAdmin(mockDb, league.leagueId, owner, 'owner');
});
afterEach(async () => {
  jest.restoreAllMocks();
  await fake.close();
  await cleanupLeague(mockDb, league);
  await admin`delete from putting_league.owner_subscriptions where owner_id = ${owner}`;
  await admin`delete from putting_league.owner_comps where owner_id = ${owner}`;
});
afterAll(async () => { await Promise.all([users.cleanup(), admin.end(), closeDb(mockDb)]); });

const post = () => POST(new Request(origin + '/api/billing/checkout', {
  method: 'POST', headers: { origin }, body: JSON.stringify({ owner: 'other', price: 'other', url: 'https://other.test' }),
}));
const open = () => getOpenSubscription(mockDb, owner);
const ban = () => admin`update auth.users set banned_until=now() + interval '1 day' where id=${owner}`;

it('requires a signed-in owner even for co-admins and site admins', async () => {
  mockViewer = '';
  expect((await post()).status).toBe(401);
  mockViewer = (await users.create()).id;
  expect((await post()).status).toBe(403);
  await insertLeagueAdmin(mockDb, league.leagueId, mockViewer, 'admin');
  expect((await post()).status).toBe(403);
  mockSiteAdmin = true;
  expect((await post()).status).toBe(403);
  expect(fake.calls).toHaveLength(0);
});

it('honors the strict limit, configuration, account availability and complimentary coverage', async () => {
  jest.mocked(withStrictRateLimit).mockResolvedValueOnce(new NextResponse(null, { status: 429 }));
  expect((await post()).status).toBe(429);
  jest.mocked(getStripe).mockReturnValueOnce(null);
  expect((await post()).status).toBe(403);
  process.env.BILLING_ENFORCED = 'false';
  expect((await post()).status).toBe(403);
  process.env.BILLING_ENFORCED = 'true';
  await admin`insert into putting_league.owner_comps(owner_id) values (${owner})`;
  expect((await post()).status).toBe(409);
  await admin`update putting_league.owner_comps set covered_through='2099-01-01' where owner_id=${owner}`;
  expect(fake.calls).toHaveLength(0);
  expect((await post()).status).toBe(200);
  await ban();
  expect((await post()).status).toBe(403);
});

it('returns only the committed session to simultaneous callers and resumes it', async () => {
  let release!: () => void;
  const both = new Promise<void>(resolve => { release = resolve; });
  fake.respond = async (_, reply) => {
    if (fake.sessions.size === 2) release();
    await both;
    return reply;
  };
  const now = Math.floor(Date.now() / 1000);
  const responses = await Promise.all([post(), post()]);
  const rows = await listOwnerSubscriptions(mockDb, owner);
  expect(rows).toHaveLength(1);
  expect(rows[0].stripe_price_id).toBe(price);
  const url = fake.sessions.get(rows[0].stripe_session_id)!.url;
  for (const response of [...responses, await post()]) expect(await response.json()).toEqual({ url });
  expect(fake.sessions.size).toBe(2);
  const params = fake.calls[0].params;
  expect(Object.fromEntries(params)).toMatchObject({
    mode: 'subscription', 'line_items[0][price]': price, 'line_items[0][quantity]': '1',
    'allowed_payment_method_types[0]': 'card', success_url: origin + '/admin/leagues?checkout=done#plan',
    cancel_url: origin + '/admin/leagues#plan',
  });
  expect(Number(params.get('expires_at')) - now).toBeCloseTo(3600, -1);
});

it('replaces an expired session and keeps the new row after league deletion', async () => {
  await post();
  const first = (await open())!;
  await fake.client.checkout.sessions.expire(first.stripe_session_id);
  expect((await post()).status).toBe(200);
  await cleanupLeague(mockDb, league);
  expect((await post()).status).toBe(403);
  expect(await listOwnerSubscriptions(mockDb, owner)).toMatchObject([{ status: 'pending' }, { status: 'expired' }]);
});

it.each(['active', 'incomplete'])('syncs a missed %s subscription before refusing another payment', async status => {
  await post();
  const session = fake.sessions.get((await open())!.stripe_session_id)!;
  Object.assign(session, { status: 'complete', subscription: 'sub', customer: 'cus' });
  const sub = { id: 'sub', customer: 'cus', status, items: { data: [{ price: { id: price } }] } };
  fake.subscriptions.set('sub', sub);
  fake.invoices.set('in', { id: 'in', status: 'paid', parent: { subscription_details: { subscription: 'sub' } } });
  if (status === 'active') fake.lines.set('in', [{
    id: 'il', period: { end: Date.parse('2027-01-01') / 1000 },
    parent: { subscription_item_details: { subscription: 'sub', proration: false } },
    pricing: { price_details: { price } },
  }]);
  const response = await post();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: 'You already have a subscription or a payment being processed. Use Manage billing.',
  });
  expect(await open()).toMatchObject({ status, paid_through: status === 'active' ? '2027-01-01' : null });
  sub.status = 'canceled';
  if (status === 'incomplete') fake.deletedCustomers.add('cus');
  expect((await post()).status).toBe(200);
  expect(fake.calls.filter(c => c.method === 'POST').map(c => c.params.get('customer')))
    .toEqual(status === 'active' ? [null, 'cus'] : [null, 'cus', null]);
  expect((await open())?.stripe_customer_id).toBe(status === 'active' ? 'cus' : null);
});

it('refuses a ban during session creation', async () => {
  fake.respond = async (_, reply) => { await ban(); return reply; };
  expect((await post()).status).toBe(403);
  expect(await open()).toBeNull();
});

it('sees a ban when the operator holds the lock first', async () => {
  let request!: ReturnType<typeof post>;
  await mockDb.transaction(async tx => {
    await lockOwnerPlan(tx, owner);
    request = post();
    await waitForLock();
    await ban();
    expect(await getOpenSubscription(tx, owner)).toBeNull();
  });
  expect((await request).status).toBe(403);
  expect(await open()).toBeNull();
});

async function waitForLock() {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if ((await admin`select 1 from pg_locks where locktype='advisory' and not granted`).length) return;
  }
  throw new Error('Expected a blocked owner lock');
}

it.each(['ban', 'delete'])('handles a %s after the locked account check', async action => {
  let lookup!: ReturnType<typeof open>;
  const execute = PostgresJsPreparedQuery.prototype.execute;
  jest.spyOn(PostgresJsPreparedQuery.prototype, 'execute').mockImplementation(async function (this: typeof PostgresJsPreparedQuery.prototype) {
    if (this.getQuery().sql.includes('insert into "putting_league"."owner_subscriptions"')) {
      if (action === 'delete') {
        await cleanupLeague(mockDb, league);
        await admin`delete from auth.users where id=${owner}`;
      } else {
        await ban();
        lookup = mockDb.transaction(async tx => {
          await lockOwnerPlan(tx, owner);
          return getOpenSubscription(tx, owner);
        });
        await waitForLock();
      }
    }
    return execute.call(this);
  });
  const response = await post();
  if (action === 'delete') {
    expect(response.status).toBe(403);
    expect(await open()).toBeNull();
  } else {
    expect(response.status).toBe(200);
    const row = await lookup;
    expect(await response.json()).toEqual({ url: fake.sessions.get(row!.stripe_session_id)!.url });
  }
});
