import { handleError } from '@/lib/errors';
import { authorizeStripeWebhook } from '@/lib/services/auth/stripe-webhook';
import { handleStripeEvent } from '@/lib/services/billing/sync';

export async function POST(request: Request) {
  try {
    const { event, pg } = authorizeStripeWebhook(await request.text(), request.headers.get('stripe-signature'));
    await handleStripeEvent(pg, event);
    return new Response(null, { status: 200 });
  } catch (error) {
    return handleError(error);
  }
}
