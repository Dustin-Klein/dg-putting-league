import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createEvent } from '@/lib/services/event';
import { deleteLeague } from '@/lib/services/league';
import {
  handleError,
  BadRequestError,
} from '@/lib/errors';
import { validateCsrfOrigin } from '@/lib/utils';
import { withStrictRateLimit } from '@/lib/middleware/rate-limit';
import { TEAM_SIZE_MAX, TEAM_SIZE_MIN } from '@/lib/types/event';
import { BRACKET_FORMATS } from '@/lib/brackets/format';
import { isValidDistance } from '@/lib/utils/event-setup';

const distanceFt = z.number().refine(isValidDistance, 'Enter 0.01 to 999.99 ft with up to 2 decimals');

const eventSchema = z.object({
  event_date: z.string().refine((val) => {
    return /^\d{4}-\d{2}-\d{2}$/.test(val) && !isNaN(Date.parse(val));
  }, {
    message: 'Event date must be a valid date in YYYY-MM-DD format',
  }),
  location: z.string().nullable(),
  lane_count: z.number().int().positive(),
  putt_distance_ft: distanceFt,
  qualification_distance_ft: distanceFt.optional(),
  access_code: z.string().trim().min(6).max(50),
  qualification_round_enabled: z.boolean().optional().default(false),
  double_grand_final: z.boolean().optional(),
  bracket_format: z.enum(BRACKET_FORMATS).optional(),
  third_place_match: z.boolean().optional(),
  bracket_frame_count: z.number().int().min(1).max(10).default(5),
  qualification_frame_count: z.number().int().min(1).max(10).default(5),
  entry_fee_per_player: z.number().min(0).nullable().optional().default(null),
  admin_fees: z.number().min(0).nullable().optional().default(null),
  admin_fee_per_player: z.number().min(0).nullable().optional().default(null),
  team_size: z.number().int().min(TEAM_SIZE_MIN).max(TEAM_SIZE_MAX).optional().default(2),
  team_assignment: z.enum(['random_pairing', 'random_flat', 'manual']).optional().default('random_pairing'),
  copy_players_from_event_id: z.string().uuid().optional(),
  handicap_enabled: z.boolean().optional(),
});

export async function POST(
  request: Request,
  { params: paramsPromise }: { params: Promise<{ leagueId: string }> | { leagueId: string } }
) {
  try {
    const params = await Promise.resolve(paramsPromise);
    const leagueId = params.leagueId;
    
    // Validate request body
    const body = await request.json();
    const validation = eventSchema.safeParse(body);

    if (!validation.success) {
      throw new BadRequestError('Invalid request body');
    }

    const event = await createEvent({
      ...validation.data,
      league_id: leagueId,
    });

    return NextResponse.json(event, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

const deleteParamsSchema = z.object({
  leagueId: z.uuid('Invalid league ID'),
});

export async function DELETE(
  request: NextRequest,
  { params: paramsPromise }: { params: Promise<{ leagueId: string }> | { leagueId: string } }
) {
  const rateLimitResponse = await withStrictRateLimit(request, 'league:delete');
  if (rateLimitResponse) return rateLimitResponse;

  try {
    validateCsrfOrigin(request);
    const { leagueId } = deleteParamsSchema.parse(await Promise.resolve(paramsPromise));
    await deleteLeague(leagueId);
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleError(error);
  }
}
