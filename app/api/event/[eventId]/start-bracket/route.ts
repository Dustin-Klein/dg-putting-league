import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { startBracketPlay } from '@/lib/services/event';
import { handleError, BadRequestError } from '@/lib/errors';
import { withStrictRateLimit } from '@/lib/middleware/rate-limit';

const teamMemberSchema = z.object({
  eventPlayerId: z.string(),
  slot: z.number().int().min(1),
});

const startBracketSchema = z.object({
  qualificationRevision: z.string().max(64).optional(),
  poolAssignments: z.array(
    z.object({
      eventPlayerId: z.string(),
      pool: z.enum(['A', 'B']),
      playerId: z.string().optional(),
      playerName: z.string().optional(),
      pfaScore: z.number().optional(),
      scoringMethod: z.enum(['qualification', 'pfa', 'default']).optional(),
      defaultPool: z.enum(['A', 'B']).optional(),
    })
  ).optional(),
  teamPairings: z.array(
    z.object({
      seed: z.number().optional(),
      poolCombo: z.string().optional(),
      combinedScore: z.number().optional(),
      members: z.array(teamMemberSchema),
    })
  ).optional(),
  // Set when the organizer hand-edited a random draw; recorded only if the bracket starts.
  teamAssignment: z.literal('manual').optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const rateLimitResponse = await withStrictRateLimit(req, 'event:start-bracket');
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const body = await req.json();
    const parsed = startBracketSchema.safeParse(body);

    if (!parsed.success) {
      throw new BadRequestError('Invalid request data');
    }

    const { eventId } = await params;
    const updatedEvent = await startBracketPlay(
      eventId,
      parsed.data.poolAssignments,
      parsed.data.teamPairings,
      { teamAssignment: parsed.data.teamAssignment, qualificationRevision: parsed.data.qualificationRevision }
    );

    return NextResponse.json(updatedEvent);
  } catch (error) {
    return handleError(error);
  }
}
