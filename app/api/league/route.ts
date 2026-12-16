import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createLeague } from '@/lib/services/league';
import { handleError, BadRequestError } from '@/lib/errors';
import { withStrictRateLimit } from '@/lib/middleware/rate-limit';

const createLeagueSchema = z.object({
  // createLeague validates the name so the caller gets its specific message.
  name: z.string(),
  city: z.string().max(100).optional(),
});

export async function POST(request: NextRequest) {
  const rateLimitResponse = await withStrictRateLimit(request, 'league:create');
  if (rateLimitResponse) return rateLimitResponse;

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new BadRequestError('Invalid JSON body');
    }

    const parsed = createLeagueSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestError('Invalid league data');
    }

    const league = await createLeague({
      name: parsed.data.name,
      city: parsed.data.city,
    });

    return NextResponse.json(league, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
