import { NextResponse } from 'next/server';
import { z } from 'zod';
import { BadRequestError, handleError } from '@/lib/errors';
import { getEntryQualification, saveEntryQualification } from '@/lib/services/qualification';
import { validateCsrfOrigin } from '@/lib/utils';

type RouteParams = { params: Promise<{ eventId: string; eventPlayerId: string }> };

const paramsSchema = z.object({
  eventId: z.uuid('Invalid event ID'),
  eventPlayerId: z.uuid('Invalid event player ID'),
});

const saveSchema = z.object({
  frames: z.array(z.object({
    frame_number: z.number().int().min(1),
    putts_made: z.number().int().min(0).max(3),
    /** The putts the editor was showing for this frame; null if it had no score. */
    expected_putts_made: z.number().int().min(0).max(3).nullable(),
  })).min(1),
  qualification_distance_ft: z.number().nullable().optional(),
});

async function parseParams(params: RouteParams['params']) {
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) throw new BadRequestError(parsed.error.issues[0].message);
  return parsed.data;
}

/** Event admin: a paid player's qualification frames. */
export async function GET(_request: Request, { params }: RouteParams) {
  try {
    const { eventId, eventPlayerId } = await parseParams(params);
    return NextResponse.json(await getEntryQualification(eventId, eventPlayerId));
  } catch (error) {
    return handleError(error);
  }
}

/** Event admin: correct or enter the listed frames; the others stay as they are. */
export async function PUT(request: Request, { params }: RouteParams) {
  try {
    validateCsrfOrigin(request);
    const { eventId, eventPlayerId } = await parseParams(params);
    const parsed = saveSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new BadRequestError('Invalid request body');
    const { frames, qualification_distance_ft } = parsed.data;
    return NextResponse.json(await saveEntryQualification(
      eventId,
      eventPlayerId,
      frames.map((frame) => ({
        frameNumber: frame.frame_number,
        puttsMade: frame.putts_made,
        expectedPuttsMade: frame.expected_putts_made,
      })),
      qualification_distance_ft
    ));
  } catch (error) {
    return handleError(error);
  }
}
