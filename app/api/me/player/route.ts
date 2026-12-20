import { NextResponse } from 'next/server';
import { z } from 'zod';
import { BadRequestError, handleError } from '@/lib/errors';
import { withRateLimit, withStrictRateLimit } from '@/lib/middleware/rate-limit';
import { cancelPlayerClaim, getMyPlayerClaim, requestPlayerClaim } from '@/lib/services/player-claim';
import type { MyPlayerClaim } from '@/lib/types/player-claim';

async function claimResponse(request: Request, action: () => Promise<MyPlayerClaim | null>) {
  const limit = request.method === 'GET' ? withRateLimit : withStrictRateLimit;
  let response;
  try {
    const limited = await limit(request, 'me:player:' + request.method);
    response = limited ?? NextResponse.json({ claim: await action() });
  } catch (error) {
    response = await handleError(error);
  }
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

function readBody(request: Request) {
  return request.json().catch(() => { throw new BadRequestError('Invalid JSON.'); });
}

export function GET(request: Request) {
  return claimResponse(request, getMyPlayerClaim);
}

export function POST(request: Request) {
  return claimResponse(request, async () => {
    const { playerId } = z.strictObject({ playerId: z.uuid() }).parse(await readBody(request));
    return requestPlayerClaim(playerId);
  });
}

export function DELETE(request: Request) {
  return claimResponse(request, async () => {
    const { claimId } = z.strictObject({ claimId: z.uuid() }).parse(await readBody(request));
    await cancelPlayerClaim(claimId);
    return null;
  });
}
