import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { EventWithDetails } from '@/lib/types/event';
import { PlayerManagement } from '../player-management';

jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const channel = { on: () => channel, subscribe: () => channel, unsubscribe: jest.fn() };
    return { channel: () => channel, removeChannel: jest.fn() };
  },
}));
jest.mock('../event-handicap', () => ({
  EntryZoneCell: () => null,
  ZoneLadderChip: () => null,
}));

const event = {
  id: 'event-1',
  league_id: 'league-1',
  status: 'pre-bracket',
  qualification_round_enabled: false,
  handicap_enabled: false,
  team_size: 2,
  players: [],
} as unknown as EventWithDetails;

describe('PlayerManagement', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('sends the event id with the default pool when creating a new player', async () => {
    const fetchMock = jest.fn((url: string) => {
      const body = url.startsWith('/api/players/search')
        ? { results: [] }
        : url === '/api/players'
          ? { playerId: 'new-player' }
          : { data: null };
      return Promise.resolve({ ok: true, json: async () => body });
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    render(<PlayerManagement event={event} isAdmin />);

    fireEvent.click(screen.getByRole('button', { name: 'Add Player' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByPlaceholderText('Search players...'), { target: { value: 'Sam' } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Add New Player' }));
    fireEvent.change(within(dialog).getByLabelText(/Full Name/), { target: { value: 'Sam Chains' } });
    fireEvent.change(within(dialog).getByLabelText(/Email/), { target: { value: 'sam@example.com' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Player' }));

    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url === '/api/players')).toBe(true));
    const [, init] = fetchMock.mock.calls.find(([url]) => url === '/api/players') as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({
      name: 'Sam Chains',
      email: 'sam@example.com',
      default_pool: 'A',
      event_id: 'event-1',
    });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/event/event-1/players/new-player', expect.objectContaining({ method: 'POST' }))
    );
  });
});
