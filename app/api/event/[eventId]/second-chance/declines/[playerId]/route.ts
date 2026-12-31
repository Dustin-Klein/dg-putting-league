import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { BadRequestError, handleError } from '@/lib/errors';
import { withRateLimit } from '@/lib/middleware/rate-limit';
import { setSecondChanceDecline } from '@/lib/services/event';

const ids = z.object({ eventId: z.uuid().toLowerCase(), playerId: z.uuid().toLowerCase() });

function declineHandler(declined: boolean) {
  return async (req: NextRequest, { params }: { params: Promise<z.infer<typeof ids>> }) => {
    const limited = await withRateLimit(req, 'event:second-chance-decline');
    if (limited) return limited;

    try {
      const parsed = ids.safeParse(await params);
      if (!parsed.success) throw new BadRequestError('Invalid event or player ID');
      const { eventId, playerId } = parsed.data;
      return NextResponse.json(await setSecondChanceDecline(eventId, playerId, declined));
    } catch (error) {
      return handleError(error);
    }
  };
}

export const PUT = declineHandler(true);
export const DELETE = declineHandler(false);
