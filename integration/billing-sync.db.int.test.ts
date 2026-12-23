import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { POST } from '@/app/api/billing/webhook/route';
import {
  findBySessionId, insertSubscription, saveSubscription,
} from '@/lib/repositories/billing-repository.db';
import { getStripe } from '@/lib/services/billing/stripe';
import { syncBilling } from '@/lib/services/billing/sync';
import { startFakeStripe } from './db/fake-stripe';
import { closeDb, createTestDb } from './db/harness';
import { testUsers } from './db/users';

jest.mock('@/lib/services/billing/stripe', () => ({ getStripe: jest.fn() }));

const db = createTestDb();
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  { max: 1, onnotice: () => {} });
const users = testUsers();
const owners: string[] = [];
const price = 'price_original';
const webhookSecret = 'whsec_fake';
let fake: Awaited<ReturnType<typeof startFakeStripe>>;
let errors: jest.SpyInstance;

beforeAll(() => { Object.assign(globalThis, { __appDb: db }); });
beforeEach(async () => {
  fake = await startFakeStripe();
  jest.mocked(getStripe).mockReturnValue({ client: fake.client, priceId: 'price_new', webhookSecret });
  errors = jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(async () => {
  jest.restoreAllMocks();
  await fake.close();
});
afterAll(async () => {
  if (owners.length) await admin`delete from putting_league.owner_subscriptions where owner_id in ${admin(owners)}`;
  await users.cleanup();
  await Promise.all([admin.end(), closeDb(db)]);
});

async function deliver(type: string, object: { id: string; [key: string]: unknown }) {
  const payload = JSON.stringify({ id: 'evt_' + randomUUID(), object: 'event', type, data: { object } });
  const signature = fake.client.webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  const { status } = await POST(new Request('http://localhost/api/billing/webhook', {
    method: 'POST', headers: { 'Stripe-Signature': signature }, body: payload,
  }));
  return status;
}

/** A finished Checkout whose first event has not arrived yet. */
async function checkout() {
  const { id: owner } = await users.create();
  owners.push(owner);
  const key = randomUUID();
  const ids = { session: 'cs_' + key, sub: 'sub_' + key, customer: 'cus_' + key };
  const row = await insertSubscription(db, { owner_id: owner, stripe_session_id: ids.session, stripe_price_id: price });
  const session = { id: ids.session, status: 'complete', subscription: ids.sub as string | null, customer: ids.customer };
  const sub = {
    id: ids.sub, customer: ids.customer, status: 'active', cancel_at_period_end: false, cancel_at: null,
    items: { has_more: false, data: [{ price: { id: price } }] },
  };
  fake.sessions.set(session.id, session);
  fake.subscriptions.set(sub.id, sub);

  function invoice(through: string, { status = 'paid', linePrice = price } = {}) {
    const id = 'in_' + randomUUID();
    const value = { id, status, parent: { subscription_details: { subscription: sub.id } } };
    fake.invoices.set(id, value);
    fake.lines.set(id, [{
      id: 'il_' + id, period: { end: Date.parse(through) / 1000 },
      parent: { subscription_item_details: { subscription: sub.id, proration: false } },
      pricing: { price_details: { price: linePrice } },
    }]);
    return value;
  }
  return {
    row, session, sub, invoice,
    saved: () => findBySessionId(db, ids.session),
    completed: () => deliver('checkout.session.completed', { id: ids.session }),
    updated: () => deliver('customer.subscription.updated', { id: ids.sub }),
  };
}

const mismatches = () => errors.mock.calls.filter(([line]) => line.includes('does not match its Checkout')).length;

it('saves a payment, ignoring duplicates and stale event contents', async () => {
  const { session, sub, row, invoice, saved, completed } = await checkout();
  invoice('2027-02-01');
  expect(await completed()).toBe(200);
  const paid = { status: 'active', stripe_subscription_id: sub.id, stripe_customer_id: session.customer,
    paid_through: '2027-02-01', closed_at: null };
  expect(await saved()).toMatchObject(paid);
  expect(await completed()).toBe(200);
  expect(await deliver('customer.subscription.updated', { ...sub, status: 'canceled' })).toBe(200);
  expect(await saved()).toEqual({ ...row, ...paid, version: 3 });
});

it('accepts all four purchase events delivered together', async () => {
  const { row, session, sub, invoice, saved, completed, updated } = await checkout();
  const { id } = invoice('2027-02-01');
  // Hold each round until all remaining deliveries have read the same row version.
  let remaining = 4;
  const waiting: Array<() => void> = [];
  fake.respond = async (call, reply) => {
    if (call.path === '/v1/subscriptions/' + sub.id && remaining > 1) {
      await new Promise<void>(resolve => {
        waiting.push(resolve);
        if (waiting.length === remaining) {
          remaining--;
          waiting.splice(0).forEach(release => release());
        }
      });
    }
    return reply;
  };
  const statuses = await Promise.all([
    deliver('customer.subscription.created', { id: sub.id }), updated(),
    deliver('invoice.paid', { id }), completed(),
  ]);
  expect(statuses).toEqual([200, 200, 200, 200]);
  expect(await saved()).toEqual({
    ...row, status: 'active', stripe_subscription_id: sub.id, stripe_customer_id: session.customer,
    paid_through: '2027-02-01', version: 4,
  });
});

it('finds the row through the session when the subscription is not saved yet', async () => {
  const { sub, saved } = await checkout();
  expect(await deliver('customer.subscription.created', { id: sub.id })).toBe(200);
  expect(await saved()).toMatchObject({ status: 'active', stripe_subscription_id: sub.id });
});

it.each(['request', 'response'])('reads again when a delayed subscription %s overlaps a newer event', async delayed => {
  const { session, sub, invoice, saved, completed, updated } = await checkout();
  const path = delayed === 'request' ? '/v1/checkout/sessions/' + session.id : '/v1/subscriptions/' + sub.id;
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  let reached = () => {};
  const waiting = new Promise<void>(resolve => { reached = resolve; });
  let first = true;
  fake.respond = async (call, reply) => {
    if (first && call.path === path) {
      first = false;
      reached();
      await held;
    }
    return reply;
  };
  const older = completed();
  await waiting;
  sub.cancel_at_period_end = true;
  invoice('2027-02-01');
  expect(await updated()).toBe(200);
  expect(await saved()).toMatchObject({ cancels: true, version: 1 });
  release();
  expect(await older).toBe(200);
  expect(await saved()).toMatchObject({ cancels: true, paid_through: '2027-02-01', version: 2 });
  expect(fake.calls.filter(call => call.path === '/v1/subscriptions/' + sub.id)).toHaveLength(3);
});

it('fails after five conflicts, and a retry succeeds', async () => {
  const { sub, saved, completed } = await checkout();
  const { respond } = fake;
  fake.respond = async (call, reply) => {
    if (call.path === '/v1/subscriptions/' + sub.id) {
      const row = (await saved())!;
      await saveSubscription(db, row, row);
    }
    return reply;
  };
  expect(await completed()).toBe(500);
  expect(await saved()).toMatchObject({ status: 'pending', version: 5 });
  fake.respond = respond;
  expect(await completed()).toBe(200);
  expect(await saved()).toMatchObject({ status: 'active', version: 6 });
});

it('does not extend paid time while renewals stay unpaid', async () => {
  const { invoice, saved, completed, updated } = await checkout();
  invoice('2027-02-01');
  await completed();
  for (const end of ['2027-03-01', '2027-04-01']) {
    invoice(end, { status: 'open' });
    expect(await updated()).toBe(200);
    expect(await saved()).toMatchObject({ status: 'active', paid_through: '2027-02-01' });
  }
});

it.each(['incomplete_expired', 'expired'])('closes an abandoned Checkout that ends as %s', async status => {
  const { session, sub, saved, updated } = await checkout();
  if (status === 'expired') {
    Object.assign(session, { status, subscription: null, customer: null });
    expect(await deliver('checkout.session.expired', { id: session.id })).toBe(200);
  } else {
    sub.status = status;
    expect(await updated()).toBe(200);
  }
  expect(await saved()).toMatchObject({
    status, closed_at: expect.any(String), open_owner_id: null, paid_through: null,
  });
});

it('finishes on retry when the save fails', async () => {
  const { row, invoice, saved, completed } = await checkout();
  invoice('2027-02-01');
  jest.spyOn(db, 'update').mockImplementationOnce(() => { throw new Error('Database unavailable'); });
  expect(await completed()).toBe(500);
  expect(await saved()).toEqual(row);
  expect(await completed()).toBe(200);
  expect(await saved()).toMatchObject({ status: 'active', paid_through: '2027-02-01' });
});

it('asks for a retry when the subscription cannot be read', async () => {
  const { row, sub, saved, completed } = await checkout();
  fake.subscriptions.delete(sub.id);
  expect(await completed()).toBe(500);
  expect(await saved()).toEqual(row);
});

it('saves the state while invoices cannot be read, and adds the paid time on retry', async () => {
  const { sub, invoice, saved, completed, updated } = await checkout();
  invoice('2027-02-01');
  await completed();
  sub.cancel_at_period_end = true;
  invoice('2027-03-01');
  const { respond } = fake;
  fake.respond = async (call, reply) => call.path === '/v1/invoices'
    ? { status: 403, body: { error: { message: 'Unavailable' } } } : reply;
  expect(await updated()).toBe(500);
  expect(await saved()).toMatchObject({ cancels: true, paid_through: '2027-02-01' });
  expect(await syncBilling(db, (await saved())!)).toEqual({ row: await saved(), paidTimeUnknown: true });
  fake.respond = respond;
  expect(await updated()).toBe(200);
  expect(await saved()).toMatchObject({ cancels: true, paid_through: '2027-03-01' });
});

it.each([
  ['a changed price', { items: { has_more: false, data: [{ price: { id: 'price_new' } }] } }],
  ['a wrong customer', { customer: 'cus_other' }],
])('credits nothing after %s, but still records the ending', async (_, changes) => {
  const { sub, invoice, saved, completed, updated } = await checkout();
  invoice('2027-02-01');
  await completed();
  Object.assign(sub, changes);
  invoice('2027-03-01');
  invoice('2027-03-01', { linePrice: 'price_new' });
  expect(await updated()).toBe(200);
  expect(await saved()).toMatchObject({ status: 'mismatch', closed_at: null, paid_through: '2027-02-01', version: 2 });
  expect(mismatches()).toBe(1);
  sub.status = 'canceled';
  expect(await deliver('customer.subscription.deleted', { id: sub.id })).toBe(200);
  expect(await saved()).toMatchObject({
    status: 'canceled', closed_at: expect.any(String), paid_through: '2027-02-01',
  });
});

it('lets only the recorded subscription close the row when the session names another', async () => {
  const { session, sub, invoice, saved, completed } = await checkout();
  invoice('2027-02-01');
  await completed();
  const other = { ...sub, id: 'sub_' + randomUUID(), status: 'canceled' };
  fake.subscriptions.set(other.id, other);
  session.subscription = other.id;
  invoice('2027-03-01');
  expect(await deliver('customer.subscription.deleted', { id: other.id })).toBe(200);
  expect(await saved()).toMatchObject({
    status: 'mismatch', closed_at: null, stripe_subscription_id: sub.id, paid_through: '2027-02-01',
  });
  sub.status = 'canceled';
  expect(await deliver('customer.subscription.deleted', { id: sub.id })).toBe(200);
  expect(await saved()).toMatchObject({
    status: 'canceled', closed_at: expect.any(String), stripe_subscription_id: sub.id, paid_through: '2027-02-01',
  });
});

it('records a payment that arrives after closing, from an event in an older format', async () => {
  const { sub, invoice, saved, updated } = await checkout();
  sub.status = 'canceled';
  await updated();
  const closed = await saved();
  expect(closed).toMatchObject({ closed_at: expect.any(String), paid_through: null });
  const { id } = invoice('2027-02-01');
  expect(await deliver('invoice.paid', { id, subscription: sub.id })).toBe(200);
  expect(await saved()).toEqual({ ...closed, paid_through: '2027-02-01', version: 2 });
});

it('accepts events that belong to no saved Checkout', async () => {
  const { row, session, saved } = await checkout();
  fake.sessions.set('cs_unshown', { ...session, id: 'cs_unshown', subscription: 'sub_unshown' });
  fake.invoices.set('in_one_time', { id: 'in_one_time', status: 'paid', parent: null });
  expect(await deliver('checkout.session.completed', { id: 'cs_unshown', metadata: { owner_id: row.owner_id } })).toBe(200);
  expect(await deliver('customer.subscription.created', { id: 'sub_unshown' })).toBe(200);
  expect(await deliver('customer.subscription.created', { id: 'sub_unknown' })).toBe(200);
  expect(await deliver('invoice.paid', { id: 'in_one_time' })).toBe(200);
  expect(await deliver('invoice.payment_failed', { id: 'in_missing' })).toBe(200);
  expect(await saved()).toEqual(row);
});
