import Stripe from 'stripe';
import { POST } from '@/app/api/billing/webhook/route';
import { _getDb, type Db } from '@/lib/db/client';
import { authorizeStripeWebhook } from '../stripe-webhook';

jest.mock('@/lib/db/client', () => ({ _getDb: jest.fn() }));

const config = {
  STRIPE_SECRET_KEY: 'sk_test_fake',
  STRIPE_WEBHOOK_SECRET: 'whsec_fake',
  STRIPE_PRICE_ID: 'price_fake',
};
const stripe = new Stripe(config.STRIPE_SECRET_KEY);
const payload = '{ "id": "evt_test", "object": "event", "type": "customer.created" }\n';

function sign(secret = config.STRIPE_WEBHOOK_SECRET, age = 0) {
  return stripe.webhooks.generateTestHeaderString({
    payload, secret, timestamp: Math.floor(Date.now() / 1000) - age,
  });
}

function post(signature: string | null, body = payload) {
  return POST(new Request('http://localhost/api/billing/webhook', {
    method: 'POST',
    headers: signature === null ? {} : { 'Stripe-Signature': signature },
    body,
  }));
}

beforeEach(() => {
  jest.replaceProperty(process, 'env', { ...process.env, ...config, BILLING_ENFORCED: 'false' });
  jest.mocked(_getDb).mockReset();
});

afterEach(() => jest.restoreAllMocks());

it('keeps Stripe webhook authorization out of the shared auth exports', () => {
  expect(jest.requireActual('@/lib/services/auth')).not.toHaveProperty('authorizeStripeWebhook');
});

it('returns the verified event and database handle', () => {
  const pg = {} as Db;
  jest.mocked(_getDb).mockReturnValue(pg);
  expect(authorizeStripeWebhook(payload, sign())).toEqual({ event: JSON.parse(payload), pg });
});

it('verifies the raw body with enforcement off and accepts an event it does not use', async () => {
  expect((await post(sign())).status).toBe(200);
  expect(_getDb).toHaveBeenCalledTimes(1);
});

it.each([
  ['missing signature', () => post(null)],
  ['forged signature', () => post(sign('whsec_other'))],
  ['altered body', () => post(sign(), payload.trim())],
  ['expired signature', () => post(sign(config.STRIPE_WEBHOOK_SECRET, 301))],
] as const)('rejects a %s before database access', async (_, send) => {
  expect((await send()).status).toBe(400);
  expect(_getDb).not.toHaveBeenCalled();
});

it.each(Object.keys(config))('returns 404 without %s', async (key) => {
  delete process.env[key];
  expect((await post(sign())).status).toBe(404);
  expect(_getDb).not.toHaveBeenCalled();
});
