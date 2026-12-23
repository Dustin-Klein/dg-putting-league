import { NextResponse } from 'next/server';
import { BadRequestError, handleError } from '@/lib/errors';
import { withStrictRateLimit } from '@/lib/middleware/rate-limit';
import { startCheckout } from '@/lib/services/billing/checkout';

export async function POST(request: Request) {
  try {
    const limited = await withStrictRateLimit(request, 'billing:checkout');
    if (limited) return limited;
    const origin = request.headers.get('origin');
    if (!origin) throw new BadRequestError('Missing origin.');
    return NextResponse.json(await startCheckout(new URL(origin).origin));
  } catch (error) {
    return handleError(error);
  }
}
