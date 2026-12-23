import 'server-only';
import Stripe from 'stripe';

let client: Stripe | undefined;

export function getStripe() {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  const priceId = process.env.STRIPE_PRICE_ID?.trim();
  if (!secretKey || !webhookSecret || !priceId) return null;

  client ??= new Stripe(secretKey, { apiVersion: Stripe.API_VERSION, timeout: 5000 });
  return { client, webhookSecret, priceId };
}
