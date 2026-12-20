import { NextResponse } from 'next/server';
import { BadRequestError, handleError } from '@/lib/errors';
import { withStrictRateLimit } from '@/lib/middleware/rate-limit';
import { reportPlayer } from '@/lib/services/player-claim';
import { playerReportSchema } from '@/lib/types/player-claim';

async function report(request: Request) {
  try {
    const limited = await withStrictRateLimit(request, 'me:player:report');
    if (limited) return limited;
    const body = await request.json().catch(() => { throw new BadRequestError('Invalid JSON.'); });
    return NextResponse.json(await reportPlayer(playerReportSchema.parse(body)));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  const response = await report(request);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
