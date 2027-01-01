import { NextResponse } from 'next/server';
import { z } from 'zod';
import { BadRequestError, handleError } from '@/lib/errors';
import { getStartingZoneSuggestions } from '@/lib/services/handicap';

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
