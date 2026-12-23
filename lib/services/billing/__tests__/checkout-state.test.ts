import type Stripe from 'stripe';
import { startFakeStripe } from '@/integration/db/fake-stripe';
import { logger } from '@/lib/utils/logger';
import { readCheckout } from '../checkout-state';
import { getStripe } from '../stripe';

jest.mock('../stripe', () => ({ getStripe: jest.fn() }));

const row = {
  stripe_session_id: 'cs_test', stripe_customer_id: null, stripe_subscription_id: null,
  stripe_price_id: 'price_original',
};
const end = '2027-02-02T23:59:59.000Z';
const seconds = Date.parse(end) / 1000;
const line = {
  id: 'il_test', period: { end: seconds },
  parent: { subscription_item_details: { subscription: { id: 'sub_test' }, proration: false } },
  pricing: { price_details: { price: { id: row.stripe_price_id } } },
};

let fake: Awaited<ReturnType<typeof startFakeStripe>>;

function invoice(id: string, status = 'paid') {
  fake.invoices.set(id, { id, status, parent: { subscription_details: { subscription: 'sub_test' } } });
  fake.lines.set(id, [line]);
}

beforeEach(async () => {
  fake = await startFakeStripe();
  jest.mocked(getStripe).mockReturnValue({ client: fake.client, priceId: 'price_new', webhookSecret: 'whsec_fake' });
  fake.sessions.set('cs_test', {
    id: 'cs_test', subscription: { id: 'sub_test' }, customer: 'cus_test', status: 'complete',
  });
  fake.subscriptions.set('sub_test', {
    id: 'sub_test', customer: { id: 'cus_test' }, status: 'active',
    items: { has_more: false, data: [{ price: row.stripe_price_id }] },
    cancel_at_period_end: false, cancel_at: null,
  });
});

afterEach(() => fake.close());

it.each(['open', 'expired', 'complete'])('handles a %s session without a subscription', async status => {
  fake.sessions.set('cs_test', { id: 'cs_test', status, subscription: null, customer: null });
  if (status === 'complete') {
    await expect(readCheckout(row)).rejects.toThrow('missing subscription');
  } else {
    expect(await readCheckout(row)).toMatchObject({
      status: status === 'open' ? 'pending' : 'expired', stripe_subscription_id: null,
      closed_at: status === 'open' ? null : expect.any(String), paid_through: null,
    });
  }
  expect(fake.calls).toHaveLength(1);
});

it.each([
  [false, null, false], [true, null, true], [false, seconds, true], [true, seconds, true],
] as const)('reads period-end %s and cancellation timestamp %s', async (periodEnd, timestamp, cancels) => {
  Object.assign(fake.subscriptions.get('sub_test')!, { cancel_at_period_end: periodEnd, cancel_at: timestamp });
  expect(await readCheckout(row)).toMatchObject({
    status: 'active', closed_at: null, cancels, cancel_at: timestamp ? end : null,
    paid_through: null, invoicesFailed: false, mismatch: false,
  });
});

it.each([
  ['wrong customer', { customer: 'cus_other' }],
  ['wrong price', { items: { data: [{ price: 'price_new' }] } }],
  ['no item', { items: { data: [] } }],
  ['multiple items', { items: { data: [{ price: row.stripe_price_id }, { price: row.stripe_price_id }] } }],
  ['more items', { items: { data: [{ price: row.stripe_price_id }], has_more: true } }],
])('keeps session IDs without credit for %s', async (_, changes) => {
  Object.assign(fake.subscriptions.get('sub_test')!, changes);
  expect(await readCheckout(row)).toMatchObject({
    status: 'mismatch', mismatch: true, stripe_customer_id: 'cus_test', stripe_subscription_id: 'sub_test',
    closed_at: null, paid_through: null,
  });
  expect(fake.calls).toHaveLength(2);
});

it('closes a canceled subscription with a different recorded customer without reading invoices', async () => {
  fake.subscriptions.get('sub_test')!.status = 'canceled';
  expect(await readCheckout({ ...row, stripe_customer_id: 'cus_saved' })).toMatchObject({
    status: 'canceled', mismatch: true, closed_at: expect.any(String), paid_through: null,
  });
  expect(fake.calls).toHaveLength(2);
});

it.each(['active', 'canceled'])('only the recorded subscription can close the row (%s)', async status => {
  fake.subscriptions.get('sub_test')!.status = 'canceled';
  fake.subscriptions.set('sub_saved', { ...fake.subscriptions.get('sub_test')!, id: 'sub_saved', status });
  expect(await readCheckout({ ...row, stripe_subscription_id: 'sub_saved' })).toMatchObject({
    status: status === 'active' ? 'mismatch' : status, mismatch: true, stripe_subscription_id: 'sub_saved',
    closed_at: status === 'active' ? null : expect.any(String), paid_through: null,
  });
  expect(fake.calls.map(c => c.path)).toEqual(['/v1/checkout/sessions/cs_test', '/v1/subscriptions/sub_saved']);
});

it('closes an incomplete_expired subscription', async () => {
  fake.subscriptions.get('sub_test')!.status = 'incomplete_expired';
  expect(await readCheckout(row)).toMatchObject({
    status: 'incomplete_expired', closed_at: expect.any(String), paid_through: null, mismatch: false,
  });
});

it('credits a late payment after cancellation, paging past prorations and unrelated lines', async () => {
  fake.pageSize = 1;
  fake.subscriptions.get('sub_test')!.status = 'canceled';
  invoice('in_old');
  invoice('in_paid');
  fake.lines.set('in_paid', [
    { id: 'il_null', parent: null },
    { ...line, id: 'il_price', pricing: { price_details: { price: 'price_new' } }, period: { end: 1 } },
    { ...line, id: 'il_sub', parent: { subscription_item_details: { subscription: 'sub_other', proration: false } }, period: { end: 1 } },
    line,
  ]);
  invoice('in_proration');
  fake.lines.set('in_proration', [{ ...line, parent: {
    subscription_item_details: { subscription: 'sub_test', proration: true },
  }, period: { end: 1 } }]);
  invoice('in_unpaid', 'open');
  expect(await readCheckout(row)).toMatchObject({
    status: 'canceled', closed_at: expect.any(String), paid_through: '2027-02-02', invoicesFailed: false,
  });
  expect(fake.calls.filter(c => c.path.endsWith('/lines')).map(c => c.path)).toEqual([
    '/v1/invoices/in_proration/lines', ...Array(4).fill('/v1/invoices/in_paid/lines'),
  ]);
});

it.each(['/v1/invoices', '/v1/invoices/in_test/lines'])('preserves status when %s fails', async path => {
  const log = jest.spyOn(logger, 'error').mockImplementation(() => {});
  invoice('in_test');
  fake.respond = async (call, reply) => call.path === path
    ? { status: 403, body: { error: { message: 'Unavailable' } } } : reply;
  expect(await readCheckout(row)).toMatchObject({
    status: 'active', stripe_subscription_id: 'sub_test', paid_through: null, invoicesFailed: true,
  });
  expect(log).toHaveBeenCalledWith('Stripe invoice read failed', {
    subscriptionId: 'sub_test', error: expect.objectContaining({ message: 'Unavailable' }),
  });
  log.mockRestore();
});

it('propagates subscription read failures for retry', async () => {
  fake.subscriptions.clear();
  await expect(readCheckout(row)).rejects.toMatchObject({ statusCode: 404, code: 'resource_missing' });
});

describe('fake Stripe', () => {
  const checkout = {
    mode: 'subscription' as const, line_items: [{ price: row.stripe_price_id }], success_url: 'https://example.test',
  };
  const invalid = { statusCode: 400, rawType: 'invalid_request_error' };

  it.each(['', null, 'cus_deleted'])('rejects portal customer %p', async customer => {
    fake.deletedCustomers.add('cus_deleted');
    await expect(fake.client.billingPortal.sessions.create({ customer: customer! }))
      .rejects.toMatchObject({ ...invalid, param: 'customer' });
    expect(fake.portals.size).toBe(0);
  });

  it.each<[string, Stripe.Checkout.SessionCreateParams]>([
    ['mode', { mode: undefined }],
    ['mode', { mode: 'payment' }],
    ['line_items[0][price]', { line_items: [{}] }],
    ['success_url', { success_url: undefined }],
  ])('rejects Checkout with invalid %s', async (param, changes) => {
    await expect(fake.client.checkout.sessions.create({ ...checkout, ...changes }))
      .rejects.toMatchObject({ ...invalid, param });
  });

  it('rejects Checkout for a deleted customer', async () => {
    fake.deletedCustomers.add('cus_deleted');
    await expect(fake.client.checkout.sessions.create({ ...checkout, customer: 'cus_deleted' }))
      .rejects.toMatchObject({ ...invalid, code: 'resource_missing', param: 'customer' });
  });

  it('replays the created Checkout when the SDK retries after a gateway failure', async () => {
    fake.respond = async (_, reply) => fake.calls.length === 1
      ? { status: 503, body: { error: { message: 'Unavailable' } } } : reply;
    const session = await fake.client.checkout.sessions.create(checkout, { idempotencyKey: 'retry' });
    expect(fake.calls).toHaveLength(2);
    expect([...fake.sessions.keys()]).toEqual(['cs_test', session.id]);
  });
});
