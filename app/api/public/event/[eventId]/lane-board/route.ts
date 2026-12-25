import { NextRequest, NextResponse } from 'next/server';
import { handleError } from '@/lib/errors';
import { withPublicBracketRateLimit } from '@/lib/middleware/rate-limit';
import { getPublicLaneBoard } from '@/lib/services/bracket/lane-board';

export async function GET(request: NextRequest, props: { params: Promise<{ eventId: string }> }) {
  const limited = await withPublicBracketRateLimit(request);
  if (limited) return limited;

  try {
    const { eventId } = await props.params;
    return NextResponse.json(await getPublicLaneBoard(eventId));
  } catch (error) {
    return handleError(error);
  }
}
