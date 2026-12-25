import { NextResponse } from 'next/server';
import { handleError } from '@/lib/errors';
import { getPartnerAccessCode } from '@/lib/services/bracket/partner-access-code';

/** Admins only: the scoring code of this event's main event or second chance, or null. */
export async function GET(_req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  try {
    const { eventId } = await params;
    return NextResponse.json(
      { access_code: await getPartnerAccessCode(eventId) },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    return handleError(error);
  }
}
