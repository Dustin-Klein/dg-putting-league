import 'server-only';
import type Stripe from 'stripe';
import type { PlanPrice } from '@/lib/types/billing';
import { describeError, logger } from '@/lib/utils/logger';

const LOOKUP_MS = 2000;
const FAILURE_MS = 60_000;
const SUCCESS_MS = 60 * FAILURE_MS;

let cached: { priceId: string; until: number; price: Promise<PlanPrice | null> } | undefined;

async function fetchPrice(client: Stripe, priceId: string): Promise<PlanPrice | null> {
  let timer: NodeJS.Timeout | undefined;
  try {
    // Manage leagues waits for this, and the SDK's timeout restarts whenever data arrives.
    const { unit_amount, currency, recurring } = await Promise.race([
      client.prices.retrieve(priceId, {}, { timeout: LOOKUP_MS, maxNetworkRetries: 0 }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Price lookup took too long')), LOOKUP_MS);
      }),
    ]);
    if (unit_amount === null || !recurring) throw new Error('Price has no fixed recurring amount');
    const format = new Intl.NumberFormat('en-US', { style: 'currency', currency });
    const { interval, interval_count: count } = recurring;
    return {
      amount: format.format(unit_amount / 10 ** format.resolvedOptions().maximumFractionDigits!),
      interval: count === 1 ? interval : `${count} ${interval}s`,
    };
  } catch (error) {
    logger.error('Stripe price read failed', { priceId, error: describeError(error) });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Null when Stripe is not configured. Loads the SDK, so call it only for an owner who could subscribe. */
export async function readOffer(withPrice: boolean): Promise<{ price: PlanPrice | null } | null> {
  const { getStripe } = await import('./stripe');
  const stripe = getStripe();
  if (!stripe) return null;
  if (!withPrice) return { price: null };

  const { client, priceId } = stripe;
  if (cached?.priceId !== priceId || cached.until <= Date.now()) {
    const entry = { priceId, until: Date.now() + SUCCESS_MS, price: fetchPrice(client, priceId) };
    cached = entry;
    void entry.price.then(price => { if (!price) entry.until = Date.now() + FAILURE_MS; });
  }
  return { price: await cached.price };
}
