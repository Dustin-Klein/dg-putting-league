import 'server-only';
import { ConflictError, InternalError } from '@/lib/errors';
import { getOpenSubscription } from '@/lib/repositories/billing-repository.db';
import { authorizeAuthenticated } from '@/lib/services/auth';
import { getStripe } from './stripe';
import { syncBilling } from './sync';

/** Works without a league or enforcement, so whoever pays can always cancel. */
export async function openBillingPortal(origin: string): Promise<{ url: string }> {
  const { pg, user } = await authorizeAuthenticated();
  const open = await getOpenSubscription(pg, user.id);
  // A missed webhook leaves the saved row without its customer and subscription.
  const row = open && (await syncBilling(pg, open)).row;
  if (!row || row.closed_at) throw new ConflictError("You don't have an active subscription.");
  if (!row.stripe_subscription_id) {
    throw new ConflictError("Your payment isn't finished, so you haven't been charged. The payment page expires within an hour.");
  }

  const stripe = getStripe();
  if (!stripe || !row.stripe_customer_id) throw new InternalError('Billing portal is unavailable');
  const { url } = await stripe.client.billingPortal.sessions.create({
    customer: row.stripe_customer_id,
    return_url: new URL('/admin/leagues?portal=done#plan', origin).href,
  });
  return { url };
}
