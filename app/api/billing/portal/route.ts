import { NextResponse } from 'next/server';
import { handleError } from '@/lib/errors';
import { withStrictRateLimit } from '@/lib/middleware/rate-limit';
import { openBillingPortal } from '@/lib/services/billing/portal';
import { validateCsrfOrigin } from '@/lib/utils';

export async function POST(request: Request) {
  const limited = await withStrictRateLimit(request, 'billing:portal');
  if (limited) return limited;

  try {
    validateCsrfOrigin(request);
    return NextResponse.json(await openBillingPortal(request.headers.get('origin')!));
  } catch (error) {
    return handleError(error);
  }
}
