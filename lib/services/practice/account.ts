import 'server-only';
import { ForbiddenError } from '@/lib/errors';
import { authorizeAuthenticated } from '@/lib/services/auth';

export async function practiceAccount() {
  const { pg, user } = await authorizeAuthenticated();
  if (user.is_anonymous) throw new ForbiddenError();
  return { pg, ownerId: user.id };
}
