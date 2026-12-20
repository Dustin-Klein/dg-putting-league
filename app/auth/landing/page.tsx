import { redirect } from 'next/navigation';
import { ForbiddenError, UnauthorizedError } from '@/lib/errors';
import { getSignInDestination } from '@/lib/services/player-claim';
import { describeError, logger } from '@/lib/utils/logger';
import { getRequestId } from '@/lib/utils/request-id';

export const dynamic = 'force-dynamic';

export default async function LandingPage() {
  let destination;
  try {
    destination = await getSignInDestination();
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) redirect('/auth/login');
    logger.error('Error loading sign-in destination', { requestId: await getRequestId(), ...describeError(error) });
    destination = '/admin/leagues';
  }
  redirect(destination);
}
