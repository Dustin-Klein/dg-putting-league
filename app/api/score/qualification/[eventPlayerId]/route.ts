import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getPlayerQualificationData,
  recordQualificationScore,
} from '@/lib/services/qualification';
import { handleError, BadRequestError } from '@/lib/errors';
import { withScoringRateLimit, recordAccessCodeFailure } from '@/lib/middleware/rate-limit';
import { validateCsrfOrigin } from '@/lib/utils';

const recordScoreSchema = z.object({
  access_code: z.string().min(1),
  frame_number: z.number().int().min(1),
  qualification_distance_ft: z.number().nullable().optional(),
  putts_made: z.number().int().min(0).max(3),
});

/**
 * GET: Get qualification data for a specific player
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ eventPlayerId: string }> }
) {
  const rateLimitResponse = await withScoringRateLimit(req);
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const { eventPlayerId } = await params;
    const { searchParams } = new URL(req.url);
    const accessCode = searchParams.get('access_code');

    if (!accessCode) {
      throw new BadRequestError('Access code is required');
    }

    const data = await getPlayerQualificationData(accessCode, eventPlayerId);

    return NextResponse.json(data);
  } catch (error) {
    await recordAccessCodeFailure(req, error);
    return handleError(error);
  }
}

/**
 * POST: Record a qualification score for a player
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ eventPlayerId: string }> }
) {
  const rateLimitResponse = await withScoringRateLimit(req);
  if (rateLimitResponse) return rateLimitResponse;

  try {
    validateCsrfOrigin(req);
    const { eventPlayerId } = await params;
    const body = await req.json();
    const parsed = recordScoreSchema.safeParse(body);

    if (!parsed.success) {
      throw new BadRequestError('Invalid request body');
    }

    const result = await recordQualificationScore(
      parsed.data.access_code,
      eventPlayerId,
      parsed.data.frame_number,
      parsed.data.putts_made,
      parsed.data.qualification_distance_ft
    );

    return NextResponse.json(result);
  } catch (error) {
    await recordAccessCodeFailure(req, error);
    return handleError(error);
  }
}
