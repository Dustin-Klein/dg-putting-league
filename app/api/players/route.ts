import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createPlayer } from '@/lib/services/player';
import { handleError, BadRequestError } from '@/lib/errors';
import { logger } from '@/lib/utils/logger';
import { withRateLimit } from '@/lib/middleware/rate-limit';

export async function POST(request: NextRequest) {
  const rateLimitResponse = await withRateLimit(request, 'players:create');
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const schema = z.object({
      name: z.string().trim().min(1),
      email: z.string().trim().email(),
      nickname: z.string().trim().optional(),
      event_id: z.uuid().optional(),
      default_pool: z.enum(['A', 'B']).optional(),
    }).refine(data => !data.default_pool || !!data.event_id);

    const body = await request.json();
    const parsed = schema.parse(body);

    const result = await createPlayer({
      name: parsed.name,
      email: parsed.email,
      nickname: parsed.nickname,
      eventId: parsed.event_id,
      defaultPool: parsed.default_pool,
    });

    logger.info('player_created', { playerId: result.id });

    return NextResponse.json({
      success: true,
      playerId: result.id,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return handleError(new BadRequestError('Invalid request data'));
    }
    return handleError(error);
  }
}
