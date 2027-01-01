import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { BadRequestError, handleError } from '@/lib/errors';
import { withRateLimit } from '@/lib/middleware/rate-limit';
import { confirmStartingZones, getStartingZoneSuggestions } from '@/lib/services/handicap';
import { confirmStartingZonesSchema } from '@/lib/services/handicap/schemas';
import { validateCsrfOrigin } from '@/lib/utils';

type RouteParams = { params: Promise<{ eventId: string }> };

const paramsSchema = z.object({ eventId: z.uuid('Invalid event ID') });

/** Event admin: starting-zone suggestions for players without a zone record. */
export async function GET(_request: Request, { params }: RouteParams) {
  try {
    const parsed = paramsSchema.safeParse(await params);
    if (!parsed.success) {
      throw new BadRequestError(parsed.error.issues[0]?.message ?? 'Invalid event ID');
    }
    return NextResponse.json(await getStartingZoneSuggestions(parsed.data.eventId));
  } catch (error) {
    return handleError(error);
  }
}

/** Event admin: confirm starting zones for finished qualifiers without a zone record. */
export async function POST(request: NextRequest, { params }: RouteParams) {
  const rateLimitResponse = await withRateLimit(request, 'event:handicap:starting-zones');
  if (rateLimitResponse) return rateLimitResponse;

  try {
    validateCsrfOrigin(request);
    const parsed = paramsSchema.safeParse(await params);
    if (!parsed.success) {
      throw new BadRequestError(parsed.error.issues[0]?.message ?? 'Invalid event ID');
    }
    const body = confirmStartingZonesSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      throw new BadRequestError(body.error.issues[0]?.message ?? 'Invalid request data');
    }
    return NextResponse.json(await confirmStartingZones(parsed.data.eventId, body.data.assignments));
  } catch (error) {
    return handleError(error);
  }
}
