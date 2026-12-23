import { handleError } from '@/lib/errors';
import { authorizeStripeWebhook } from '@/lib/services/auth/stripe-webhook';

export async function POST(request: Request) {
  try {
    authorizeStripeWebhook(await request.text(), request.headers.get('stripe-signature'));
    // Ask Stripe to retry until event processing is in place.
    return new Response(null, { status: 503 });
  } catch (error) {
    return handleError(error);
  }
}
