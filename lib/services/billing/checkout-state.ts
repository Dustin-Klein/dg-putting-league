import 'server-only';
import type Stripe from 'stripe';
import { describeError, logger } from '@/lib/utils/logger';
import { getStripe } from './stripe';

type Checkout = {
  stripe_session_id: string;
  stripe_subscription_id: string | null;
  stripe_customer_id: string | null;
  stripe_price_id: string;
};

function id(value: string | { id: string } | null | undefined) {
  return typeof value === 'string' ? value : value?.id ?? null;
}

async function paidTime(client: Stripe, subscription: string, price: string) {
  try {
    for await (const invoice of client.invoices.list({ subscription, status: 'paid' })) {
      for await (const line of client.invoices.listLineItems(invoice.id)) {
        const item = line.parent?.subscription_item_details;
        if (item?.proration === false && id(item.subscription) === subscription &&
            id(line.pricing?.price_details?.price) === price) {
          return { paid_through: new Date(line.period.end * 1000).toISOString().slice(0, 10), invoicesFailed: false };
        }
      }
    }
    return { paid_through: null, invoicesFailed: false };
  } catch (error) {
    logger.error('Stripe invoice read failed', { subscriptionId: subscription, error: describeError(error) });
    return { paid_through: null, invoicesFailed: true };
  }
}

export async function readCheckout(row: Checkout) {
  const stripe = getStripe();
  if (!stripe) throw new Error('Stripe is not configured');
  const { client } = stripe;
  const session = await client.checkout.sessions.retrieve(row.stripe_session_id);
  const subscription = row.stripe_subscription_id ?? id(session.subscription);
  const customer = id(session.customer);
  const ids = {
    stripe_customer_id: row.stripe_customer_id ?? customer,
    stripe_subscription_id: subscription,
  };
  const noPayment = { paid_through: null, invoicesFailed: false };

  if (!subscription) {
    if (session.status !== 'open' && session.status !== 'expired') {
      throw new Error('Checkout missing subscription');
    }
    const expired = session.status === 'expired';
    return {
      ...ids, ...noPayment, status: expired ? 'expired' : 'pending', mismatch: false,
      closed_at: expired ? new Date().toISOString() : null, cancels: false, cancel_at: null,
    };
  }

  const sub = await client.subscriptions.retrieve(subscription);
  const final = sub.status === 'canceled' || sub.status === 'incomplete_expired';
  const mismatch = id(session.subscription) !== subscription || !customer ||
    customer !== id(sub.customer) || customer !== ids.stripe_customer_id ||
    sub.items.has_more || sub.items.data.length !== 1 || id(sub.items.data[0].price) !== row.stripe_price_id;

  return {
    ...ids, mismatch,
    status: mismatch && !final ? 'mismatch' : sub.status,
    closed_at: final ? new Date().toISOString() : null,
    cancels: sub.cancel_at_period_end || sub.cancel_at != null,
    cancel_at: sub.cancel_at == null ? null : new Date(sub.cancel_at * 1000).toISOString(),
    ...mismatch ? noPayment : await paidTime(client, subscription, row.stripe_price_id),
  };
}
