import 'server-only';
import { _getDb } from '@/lib/db/client';
import { BadRequestError, NotFoundError } from '@/lib/errors';
import { getStripe } from '../billing/stripe';

export function authorizeStripeWebhook(body: string, signature: string | null) {
  const stripe = getStripe();
  if (!stripe) throw new NotFoundError();

  let event;
  try {
    event = stripe.client.webhooks.constructEvent(body, signature ?? '', stripe.webhookSecret);
  } catch {
    throw new BadRequestError('Invalid Stripe webhook');
  }
  return { event, pg: _getDb() };
}
