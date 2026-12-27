import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getEventPayouts,
  updateEventPayouts,
} from '@/lib/services/event';
import { requireEventAdmin } from '@/lib/services/auth/require-event-admin';
import { handleError, BadRequestError } from '@/lib/errors';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ eventId: string }> }
) {
  try {
    const { eventId } = await params;
    // null when the event has no entry fee
    return NextResponse.json(await getEventPayouts(eventId));
  } catch (error) {
    return handleError(error);
  }
}

const payoutStructureSchema = z.object({
  payout_structure: z
    .array(
      z.object({
        place: z.number().int().positive(),
        percentage: z.number().min(0).max(100),
      })
    )
    .nullable(),
  payout_pool_override: z.number().nonnegative().finite().nullable().optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ eventId: string }> }
) {
  try {
    const { eventId } = await params;
    await requireEventAdmin(eventId);

    const body = await req.json();
    const parsed = payoutStructureSchema.safeParse(body);

    if (!parsed.success) {
      throw new BadRequestError('Invalid payout structure');
    }

    await updateEventPayouts(eventId, parsed.data.payout_structure, parsed.data.payout_pool_override);

    const updatedPayouts = await getEventPayouts(eventId);
    return NextResponse.json(updatedPayouts);
  } catch (error) {
    return handleError(error);
  }
}
