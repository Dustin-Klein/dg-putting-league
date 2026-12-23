import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type Stripe from 'stripe';

const mockLoaded = jest.fn();
const mockStripe = jest.fn();
jest.mock('@/lib/services/billing/stripe', () => {
  mockLoaded();
  return { getStripe: mockStripe };
});
const mockRows = jest.fn();
const mockComp = jest.fn();
const mockOwns = jest.fn();
jest.mock('@/lib/repositories/billing-repository.db', () => ({
  listOwnerSubscriptions: mockRows, getOwnerComp: mockComp, countOwnerNights: async () => 0,
}));
jest.mock('@/lib/repositories/league-repository.db', () => ({
  ownsAnyLeague: mockOwns, getLeagueOwnerId: async () => 'owner',
}));
jest.mock('@/lib/services/auth', () => {
  const authorize = async () => ({ pg: {}, user: { id: 'owner' } });
  return { authorizeAuthenticated: authorize, authorizeLeagueAdmin: authorize };
});

const now = new Date('2027-01-10T00:30:00Z');
const row = (overrides: object = {}) => ({
  status: 'active', cancels: false, paid_through: '2027-02-01', closed_at: null, stripe_subscription_id: 'sub', ...overrides,
});
const ended = row({ status: 'canceled', closed_at: '2027-01-01T00:00:00Z' });
const checkout = row({ status: 'pending', stripe_subscription_id: null, paid_through: null });
const price = { unit_amount: 1234, currency: 'usd', recurring: { interval: 'month', interval_count: 1 } };
const retrieve = jest.fn();
let plan: typeof import('@/lib/services/billing/plan');

beforeEach(async () => {
  jest.resetModules();
  jest.resetAllMocks();
  jest.useFakeTimers({ now, doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'nextTick'] });
  jest.replaceProperty(process, 'env', { ...process.env, BILLING_ENFORCED: 'true' });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockRows.mockResolvedValue([]);
  mockComp.mockResolvedValue(null);
  mockOwns.mockResolvedValue(true);
  retrieve.mockResolvedValue(price);
  mockStripe.mockReturnValue({ client: { prices: { retrieve } }, priceId: 'price_a' });
  plan = await import('@/lib/services/billing/plan');
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it.each([
  ['nothing', [], null],
  ['an unpaid old Checkout', [row({ status: 'expired', paid_through: null, closed_at: '2027-01-01' })], null],
  ['an old subscription', [ended], 'ended'],
  ['a new Checkout beside an old subscription', [checkout, ended], 'checkout'],
  ['a mismatch without a subscription', [row({ status: 'mismatch', stripe_subscription_id: null })], 'problem'],
  ['a mismatch set to cancel', [row({ status: 'mismatch', cancels: true })], 'problem'],
  ['an incomplete payment', [row({ status: 'incomplete' })], 'processing'],
  ['active with nothing paid, set to cancel', [row({ paid_through: null, cancels: true })], 'processing'],
  ['past due, set to cancel', [row({ status: 'past_due', cancels: true })], 'overdue'],
  ['active, yesterday 7 days past the paid time', [row({ paid_through: '2027-01-02' })], 'renewing'],
  ['active, yesterday 8 days past the paid time', [row({ paid_through: '2027-01-01' })], 'overdue'],
  ['set to cancel', [row({ cancels: true })], 'ending'],
  ['renewing', [row()], 'renewing'],
  ['unpaid', [row({ status: 'unpaid' })], 'problem'],
] as const)('describes %s', (_, rows, state) => {
  expect(plan.billingState([...rows], now)).toBe(state);
});

it('loads Stripe only for an owner who could subscribe', async () => {
  await plan.getLeaguePlan('league');
  mockRows.mockResolvedValue([row()]);
  expect(await plan.getOwnerPlan()).toMatchObject({ billing: 'renewing', canSubscribe: false, price: null });
  mockRows.mockResolvedValue([checkout]);
  mockOwns.mockResolvedValue(false);
  expect(await plan.getOwnerPlan()).toMatchObject({ billing: 'checkout', ownsLeague: false, canSubscribe: false });
  mockOwns.mockResolvedValue(true);
  mockComp.mockResolvedValue({ through: null });
  expect(await plan.getOwnerPlan()).toMatchObject({ canSubscribe: false });
  mockComp.mockResolvedValue(null);
  delete process.env.BILLING_ENFORCED;
  expect(await plan.getOwnerPlan()).toMatchObject({ enforced: false, billing: 'checkout', canSubscribe: false });
  mockRows.mockResolvedValue([ended]);
  expect(await plan.getOwnerPlan()).toBeNull();
  expect(mockLoaded).not.toHaveBeenCalled();

  process.env.BILLING_ENFORCED = 'true';
  expect(await plan.getOwnerPlan()).toMatchObject({ billing: 'ended', canSubscribe: true });
  expect(mockLoaded).toHaveBeenCalledTimes(1);
  mockStripe.mockReturnValue(null);
  expect(await plan.getOwnerPlan()).toMatchObject({ canSubscribe: false, price: null });
});

it('shows no price for a Checkout that is already open', async () => {
  mockRows.mockResolvedValue([checkout]);
  expect(await plan.getOwnerPlan()).toMatchObject({ canSubscribe: true, price: null });
  expect(retrieve).not.toHaveBeenCalled();
});

it.each([
  [price, { amount: '$12.34', interval: 'month' }],
  [{ ...price, currency: 'jpy', recurring: { interval: 'month', interval_count: 3 } }, { amount: '¥1,234', interval: '3 months' }],
  [{ ...price, unit_amount: null }, null],
])('formats a price', async (saved, shown) => {
  retrieve.mockResolvedValue(saved);
  expect(await plan.getOwnerPlan()).toMatchObject({ canSubscribe: true, price: shown });
});

it('caches a price for an hour, a failure for a minute, and neither for another price', async () => {
  const load = async (after: number) => {
    jest.setSystemTime(Date.now() + after);
    return (await plan.getOwnerPlan())!.price?.amount;
  };
  retrieve.mockRejectedValueOnce(new Error('down'));
  expect(await load(0)).toBeUndefined();
  expect(await load(59_000)).toBeUndefined();
  expect(retrieve).toHaveBeenCalledTimes(1);
  expect(await load(1_000)).toBe('$12.34');
  await load(59 * 60_000);
  expect(retrieve).toHaveBeenCalledTimes(2);
  await load(60_000);
  expect(retrieve).toHaveBeenCalledTimes(3);
  mockStripe.mockReturnValue({ client: { prices: { retrieve } }, priceId: 'price_b' });
  await load(0);
  expect(retrieve).toHaveBeenLastCalledWith('price_b', {}, expect.anything());
});

it.each([
  ['never answers', () => {}],
  ['trickles its answer', (res: ServerResponse) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    const timer = setInterval(() => res.write(' '), 200);
    res.on('close', () => clearInterval(timer));
  }],
])('gives up after 2 seconds, once a minute, when Stripe %s', async (_, respond) => {
  let requests = 0;
  const server = createServer((_req, res) => { requests++; respond(res); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { default: StripeClient } = await import('stripe');
  const client: Stripe = new StripeClient('sk_test_fake', {
    host: '127.0.0.1', port: (server.address() as AddressInfo).port, protocol: 'http',
  });
  mockStripe.mockReturnValue({ client, priceId: 'price_a' });
  const started = performance.now();
  for (let i = 0; i < 2; i++) {
    expect(await plan.getOwnerPlan()).toMatchObject({ canSubscribe: true, price: null });
  }
  expect(performance.now() - started).toBeLessThan(3000);
  expect(requests).toBe(1);
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
});

it('ignores a late failure, and leaves no timer after a fast answer', async () => {
  const unhandled = jest.fn();
  process.on('unhandledRejection', unhandled);
  jest.useFakeTimers({ now, doNotFake: ['setImmediate', 'nextTick'] });
  let fail!: (error: Error) => void;
  retrieve.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
  const slow = plan.getOwnerPlan();
  await jest.advanceTimersByTimeAsync(2000);
  expect(await slow).toMatchObject({ price: null });
  fail(new Error('late'));
  await new Promise(resolve => setImmediate(resolve));
  expect(unhandled).not.toHaveBeenCalled();
  process.off('unhandledRejection', unhandled);

  jest.setSystemTime(Date.now() + 60_000);
  expect(await plan.getOwnerPlan()).toMatchObject({ price: { amount: '$12.34' } });
  expect(jest.getTimerCount()).toBe(0);
});
