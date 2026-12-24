import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createPlayerInEvent, removeUnpaidPlayers } from '@/lib/services/event-player';
import { BadRequestError, handleError } from '@/lib/errors';
import { logger } from '@/lib/utils/logger';
import { withRateLimit } from '@/lib/middleware/rate-limit';

const paramsSchema = z.object({ eventId: z.uuid('Invalid event ID') });

const bodySchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().email(),
  nickname: z.string().trim().optional(),
  default_pool: z.enum(['A', 'B']).optional(),
});

const removeUnpaidSchema = z.object({ eventPlayerIds: z.array(z.uuid()).min(1).max(500) });

/** Event admin: create a new player and enter them in this event. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const rateLimitResponse = await withRateLimit(request, 'players:create');
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const { eventId } = paramsSchema.parse(await params);
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new BadRequestError('Invalid request data');

    const { name, email, nickname, default_pool } = parsed.data;
    const entry = await createPlayerInEvent(eventId, { name, email, nickname, defaultPool: default_pool });

    logger.info('player_created', { playerId: entry.player_id, eventId });

    return NextResponse.json({ success: true, data: entry });
  } catch (error) {
    return handleError(error);
  }
}

/** Event admin: remove the listed players who are still unpaid; returns the ids that were removed. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  try {
    const { eventId } = paramsSchema.parse(await params);
    const parsed = removeUnpaidSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new BadRequestError('Invalid request data');

    const removedIds = await removeUnpaidPlayers(eventId, parsed.data.eventPlayerIds);

    return NextResponse.json({ success: true, data: { removedIds } });
  } catch (error) {
    return handleError(error);
  }
}
