import 'server-only';
import type Stripe from 'stripe';
import type { Executor } from '@/lib/db/tx';
import { InternalError } from '@/lib/errors';
import {
  findBySessionId, findBySubscriptionId, saveSubscription, type OwnerSubscription,
} from '@/lib/repositories/billing-repository.db';
import { logger } from '@/lib/utils/logger';
import { readCheckout } from './checkout-state';
import { getStripe } from './stripe';

// Four purchase webhooks can race with the owner opening the portal or Checkout.
const MAX_ATTEMPTS = 5;

/** Reads Stripe, so never call it inside a transaction. Throws if the subscription can't be read or saved. */
export async function syncBilling(ex: Executor, row: OwnerSubscription) {
  let current: OwnerSubscription | null = row;
  for (let attempt = 0; current && attempt < MAX_ATTEMPTS; attempt++) {
    const { mismatch, invoicesFailed, ...state } = await readCheckout(current);
    const saved = await saveSubscription(ex, current, state);
    if (saved) {
      if (mismatch) {
        logger.error('Stripe subscription does not match its Checkout', {
          sessionId: saved.stripe_session_id, subscriptionId: saved.stripe_subscription_id,
        });
      }
      return { row: saved, paidTimeUnknown: invoicesFailed };
    }
    current = await findBySessionId(ex, row.stripe_session_id);
  }
  throw new InternalError('Subscription kept changing while syncing with Stripe');
}

async function findRow(ex: Executor, client: Stripe, subscription: string) {
  const row = await findBySubscriptionId(ex, subscription);
  if (row) return row;
  for await (const session of client.checkout.sessions.list({ subscription })) {
    const found = await findBySessionId(ex, session.id);
    if (found) return found;
  }
  return null;
}

async function findEventRow(ex: Executor, client: Stripe, event: Stripe.Event) {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.expired':
      return findBySessionId(ex, event.data.object.id);
    case 'invoice.paid': {
      // The event's own invoice may use an older API version's format.
      const invoice = await client.invoices.retrieve(event.data.object.id!);
      const subscription = invoice.parent?.subscription_details?.subscription;
      if (!subscription) return null;
      return findRow(ex, client, typeof subscription === 'string' ? subscription : subscription.id);
    }
    default:
      return findRow(ex, client, (event.data.object as Stripe.Subscription).id);
  }
}

/** Throws when Stripe should send the event again. */
export async function handleStripeEvent(ex: Executor, event: Stripe.Event) {
  const { type } = event;
  if (type !== 'checkout.session.completed' && type !== 'checkout.session.expired' &&
      type !== 'invoice.paid' && !type.startsWith('customer.subscription.')) return;

  const stripe = getStripe();
  if (!stripe) throw new InternalError('Stripe is not configured');
  const row = await findEventRow(ex, stripe.client, event);
  if (!row) {
    logger.info('Stripe event has no billing record', { eventId: event.id, type });
    return;
  }
  const { paidTimeUnknown } = await syncBilling(ex, row);
  if (paidTimeUnknown) throw new InternalError('Stripe invoices could not be read');
}
