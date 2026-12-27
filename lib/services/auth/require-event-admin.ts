import 'server-only';
import { authorizeEventAdmin } from '@/lib/services/auth';

/**
 * Ensure the current user is an admin of the event's league.
 * Returns the authenticated user and direct Postgres connection for this event.
 */
export async function requireEventAdmin(eventId: string) {
  const { user, pg } = await authorizeEventAdmin(eventId);
  return { pg, user };
}
