import 'server-only';
import { getEventAccessCode, getEventLink } from '@/lib/repositories/event-repository.db';
import { requireEventAdmin } from '@/lib/services/auth/require-event-admin';
import { loanPair } from '@/lib/services/lane';

/** The scoring code of this event's main event or second chance, for the TV; null unless that one is in bracket play. */
export async function getPartnerAccessCode(eventId: string): Promise<string | null> {
  const { pg } = await requireEventAdmin(eventId);
  const pair = await loanPair(pg, eventId);
  if (!pair) return null;

  const partnerId = pair.parentId === eventId ? pair.childId : pair.parentId;
  const [event, partner] = await Promise.all([getEventLink(pg, eventId), getEventLink(pg, partnerId)]);
  // The caller is an admin of the requested event's league only.
  if (!event || !partner || partner.league_id !== event.league_id || partner.status !== 'bracket') return null;
  return getEventAccessCode(pg, partnerId);
}
