import { render, screen } from '@testing-library/react';
import type { AdminLeagueEvent } from '@/lib/services/event';
import { EventsList } from '../events-list';

jest.mock('../create-event-dialog', () => ({ CreateEventDialog: () => null }));
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));

const main = {
  id: 'main-1', league_id: 'league-1', event_date: '2026-12-22', status: 'bracket', parent_event_id: null, link_type: null,
  qualification_round_enabled: false, lane_count: 2, putt_distance_ft: 25, participant_count: 8, paid_count: 8,
  entry_fee_per_player: null, match_progress: null, borrowed_lane_labels: [],
} as unknown as AdminLeagueEvent;

it('links the main event and its second chance with View event', () => {
  const secondChance: AdminLeagueEvent = { ...main, id: 'sc-1', status: 'pre-bracket', parent_event_id: 'main-1', link_type: 'second_chance' };
  render(<EventsList events={[main, secondChance]} leagueId="league-1" isAdmin />);
  expect(screen.getAllByRole('link', { name: 'View event' }).map((link) => link.getAttribute('href')))
    .toEqual(['/admin/event/main-1', '/admin/event/sc-1']);
});
