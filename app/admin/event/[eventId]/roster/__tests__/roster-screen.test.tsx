import { render, screen, within } from '@testing-library/react';
import { RosterScreen } from '../roster-screen';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const entry = (id: string, name: string, zone: number) => ({ id, zone, putt_distance_ft: 20, player: { full_name: name, player_number: null } });

it('leaves substituted-out players off the TV roster and its counts', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      event_date: '2026-11-17', location: null, link_type: null, handicap_enabled: true, viewer_is_admin: true,
      players: [entry('out', 'Sam Out', 3), entry('a', 'Jo Putter', 1), entry('b', 'Lee Basket', 1)],
      substituted_out_ids: ['out'],
    }),
  }) as unknown as typeof fetch;
  render(<RosterScreen eventId="event-1" />);

  const list = await screen.findByRole('list', { name: 'Registered players' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  expect(screen.queryByText('Sam Out')).toBeNull();
  expect(screen.getByText('players registered').parentElement).toHaveTextContent('2players registered');
  expect(screen.getByText('Zone 1 · 2')).toBeInTheDocument();
  expect(screen.queryByText(/Zone 3 · /)).toBeNull();
});
