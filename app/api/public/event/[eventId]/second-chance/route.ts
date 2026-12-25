import { NextRequest, NextResponse } from 'next/server';
import { handleError } from '@/lib/errors';
import { withPublicBracketRateLimit } from '@/lib/middleware/rate-limit';
import { getSecondChanceSignup } from '@/lib/services/event/second-chance';

export async function GET(request: NextRequest, props: { params: Promise<{ eventId: string }> }) {
  const limited = await withPublicBracketRateLimit(request);
  if (limited) return limited;

  try {
    const { eventId } = await props.params;
    return NextResponse.json({ signup: await getSecondChanceSignup(eventId) });
  } catch (error) {
    return handleError(error);
  }
}
