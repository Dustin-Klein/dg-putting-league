import { NextResponse } from 'next/server';
import { z } from 'zod';
import { BadRequestError, handleError } from '@/lib/errors';
import { withMyPlayerRateLimit, withRateLimit } from '@/lib/middleware/rate-limit';
import { claimPlayer, getMyPlayerState, unlinkPlayer } from '@/lib/services/player-claim';
import type { MyPlayerState } from '@/lib/types/player-claim';

async function claimResponse(
  request: Request,
  action: () => Promise<MyPlayerState>,
  limit = () => withRateLimit(request, 'me:player:' + request.method),
) {
  let response;
  try {
    const limited = await limit();
    response = limited ?? NextResponse.json(await action());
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
  const playerId = new URL(request.url).searchParams.get('playerId') ?? undefined;
  return claimResponse(
    request,
    async () => getMyPlayerState(z.uuid().optional().parse(playerId)),
    playerId === undefined ? () => withMyPlayerRateLimit(request) : undefined,
  );
}

export function POST(request: Request) {
  return claimResponse(request, async () => {
    const { playerId } = z.strictObject({ playerId: z.uuid() }).parse(await readBody(request));
    return claimPlayer(playerId);
  });
}

export function DELETE(request: Request) {
  return claimResponse(request, async () => {
    const { claimId } = z.strictObject({ claimId: z.uuid() }).parse(await readBody(request));
    return unlinkPlayer(claimId);
  });
}
