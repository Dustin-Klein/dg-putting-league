import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { EventWithDetails } from '@/lib/types/event';
import { PlayerManagement } from '../player-management';

const mockToast = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));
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
  beforeEach(() => {
    jest.useFakeTimers();
    mockToast.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  async function submitNewPlayer(createResponse: { ok: boolean; body: unknown }) {
    const fetchMock = jest.fn<Promise<{ ok: boolean; json: () => Promise<unknown> }>, [string, RequestInit?]>((url) =>
      Promise.resolve(
        url.startsWith('/api/players/search')
          ? { ok: true, json: async () => ({ results: [] }) }
          : { ok: createResponse.ok, json: async () => createResponse.body }
      )
    );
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
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add Player' }));
    });
    return fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
  }

  it('creates and enters a new player with one request and lists the entry', async () => {
    const posts = await submitNewPlayer({
      ok: true,
      body: {
        success: true,
        data: {
          id: 'entry-1',
          event_id: 'event-1',
          player_id: 'new-player',
          created_at: '2026-10-08T00:00:00Z',
          payment_type: null,
          is_new: true,
          player: { id: 'new-player', full_name: 'Sam Chains', player_number: 42, default_pool: 'A' },
        },
      },
    });

    expect(await screen.findByText('Sam Chains')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posts).toHaveLength(1);
    expect(posts[0][0]).toBe('/api/event/event-1/players');
    expect(JSON.parse(posts[0][1]!.body as string)).toEqual({
      name: 'Sam Chains',
      email: 'sam@example.com',
      default_pool: 'A',
    });
  });

  it('lists nobody and reports the failure when the request fails', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    const posts = await submitNewPlayer({ ok: false, body: { error: 'Internal Server Error' } });

    await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(1));
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('Failed to create new player') }));
    expect(posts).toHaveLength(1);
    expect(screen.queryByText('Sam Chains')).toBeNull();
    consoleError.mockRestore();
  });
});
