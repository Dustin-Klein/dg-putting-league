import 'server-only';
import Stripe from 'stripe';
import { lockOwnerPlan, withTransaction } from '@/lib/db/tx';
import { ConflictError, ForbiddenError, InternalError } from '@/lib/errors';
import {
  getOpenSubscription, getOwnerComp, insertSubscription, listOwnerSubscriptions,
} from '@/lib/repositories/billing-repository.db';
import { ownsAnyLeague } from '@/lib/repositories/league-repository.db';
import { isAccountAvailable } from '@/lib/repositories/player-claim-repository.db';
import { authorizeAuthenticated } from '@/lib/services/auth';
import { billingEnforced } from './entitlements';
import { getStripe } from './stripe';
import { syncBilling } from './sync';

async function createSession(client: Stripe, price: string, origin: string, customer?: string | null) {
  const params: Stripe.Checkout.SessionCreateParams = {
    mode: 'subscription',
    line_items: [{ price, quantity: 1 }],
    allowed_payment_method_types: ['card'],
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    success_url: origin + '/admin/leagues?checkout=done#plan',
    cancel_url: origin + '/admin/leagues#plan',
  };
  if (customer) {
    try {
      return await client.checkout.sessions.create({ ...params, customer });
    } catch (error) {
      if (!(error instanceof Stripe.errors.StripeInvalidRequestError &&
          error.code === 'resource_missing' && error.param === 'customer')) throw error;
    }
  }
  return client.checkout.sessions.create(params);
}

const unavailable = () => new ForbiddenError('This account is unavailable.');
const alreadySubscribed = () => new ConflictError(
  'You already have a subscription or a payment being processed. Use Manage billing.'
);

export async function startCheckout(origin: string) {
  const { pg, user: { id } } = await authorizeAuthenticated();
  const stripe = getStripe();
  if (!billingEnforced() || !stripe) throw new ForbiddenError('Checkout is unavailable.');
  if (!await ownsAnyLeague(pg, id)) throw new ForbiddenError('Only league owners can subscribe.');
  if ((await getOwnerComp(pg, id))?.through === null) {
    throw new ConflictError('You already have open-ended complimentary coverage.');
  }

  const { client, priceId } = stripe;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!await isAccountAvailable(pg, id)) throw unavailable();
    const open = await getOpenSubscription(pg, id);
    if (open) {
      if (!open.stripe_subscription_id) {
        const session = await client.checkout.sessions.retrieve(open.stripe_session_id);
        if (session.status === 'open' && !session.subscription && session.url) return { url: session.url };
      }
      const { row } = await syncBilling(pg, open);
      if (!row.closed_at) throw alreadySubscribed();
    }

    const [latest] = await listOwnerSubscriptions(pg, id);
    const session = await createSession(client, priceId, origin, latest?.stripe_customer_id);
    if (!session.url) throw new InternalError('Missing Checkout URL');
    try {
      await withTransaction(pg, async tx => {
        await lockOwnerPlan(tx, id);
        if (!await isAccountAvailable(tx, id)) throw unavailable();
        await insertSubscription(tx, {
          owner_id: id, stripe_session_id: session.id, stripe_price_id: priceId,
          stripe_customer_id: typeof session.customer === 'string' ? session.customer : session.customer?.id,
        });
      });
      return { url: session.url };
    } catch (error) {
      const cause = ((error as Error)?.cause ?? error) as { code?: string; constraint_name?: string };
      if (cause.code === '23503' && cause.constraint_name === 'owner_subscriptions_open_owner_id_fkey') {
        throw unavailable();
      }
      if (cause.code !== '23505' || cause.constraint_name !== 'owner_subscriptions_open_owner_id_key') throw error;
    }
  }
  throw alreadySubscribed();
}
