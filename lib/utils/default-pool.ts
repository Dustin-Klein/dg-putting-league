import { usesPools } from '@/lib/services/team/composition';
import type { EventWithDetails } from '@/lib/types/event';

export type DefaultPoolEvent = Pick<EventWithDetails, 'team_size' | 'team_assignment' | 'handicap_enabled'>;

/** Whether to ask for a new player's default pool when they are created for this event. */
export function offersDefaultPool(event: DefaultPoolEvent): boolean {
  return !event.handicap_enabled && usesPools({ teamSize: event.team_size, teamAssignment: event.team_assignment });
}
