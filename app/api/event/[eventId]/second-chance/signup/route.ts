import { NextRequest, NextResponse } from 'next/server';
import { getSecondChanceAdminSignup } from '@/lib/services/event';
import { handleError } from '@/lib/errors';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  try {
    const { eventId } = await params;
    return NextResponse.json({ signup: await getSecondChanceAdminSignup(eventId) });
  } catch (error) {
    return handleError(error);
  }
}
