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
  team_assignment: 'random_pairing',
  players: [],
} as unknown as EventWithDetails;

describe('PlayerManagement', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockToast.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  /** Radix renders a native select for forms, which jsdom can drive. */
  const poolSelect = (dialog: HTMLElement) => dialog.querySelector('select') as HTMLSelectElement;

  async function openNewPlayerForm() {
    fireEvent.click(screen.getByRole('button', { name: 'Add Player' }));
    const dialog = await screen.findByRole('dialog');
    await searchAndOpenForm(dialog);
    return dialog;
  }

  async function searchAndOpenForm(dialog: HTMLElement) {
    fireEvent.change(within(dialog).getByPlaceholderText('Search players...'), { target: { value: 'Sam' } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Add New Player' }));
  }

  async function submitNewPlayer(createResponse: { ok: boolean; body: unknown }, pickPool?: 'A' | 'B', overrides: Partial<EventWithDetails> = {}) {
    const fetchMock = jest.fn<Promise<{ ok: boolean; json: () => Promise<unknown> }>, [string, RequestInit?]>((url) =>
      Promise.resolve(
        url.startsWith('/api/players/search')
          ? { ok: true, json: async () => ({ results: [] }) }
          : { ok: createResponse.ok, json: async () => createResponse.body }
      )
    );
    global.fetch = fetchMock as unknown as typeof fetch;
    render(<PlayerManagement event={{ ...event, ...overrides }} isAdmin />);

    const dialog = await openNewPlayerForm();
    expect(within(dialog).queryAllByText(/Default Pool/)).toHaveLength(pickPool ? 1 : 0);
    fireEvent.change(within(dialog).getByLabelText(/Full Name/), { target: { value: 'Sam Chains' } });
    fireEvent.change(within(dialog).getByLabelText(/Email/), { target: { value: 'sam@example.com' } });
    if (pickPool) fireEvent.change(poolSelect(dialog), { target: { value: pickPool } });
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
    }, 'A');

    expect(await screen.findByText('Sam Chains')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posts).toHaveLength(1);
    expect(posts[0][0]).toBe('/api/event/event-1/players');
    expect(JSON.parse(posts[0][1]!.body as string)).toEqual({
      name: 'Sam Chains',
      email: 'sam@example.com',
      default_pool: 'A',
    });

    expect(poolSelect(await openNewPlayerForm()).value).toBe('B');
  });

  it.each<[string, Partial<EventWithDetails>]>([
    ['a handicap event', { handicap_enabled: true }],
    ['a flat random draw', { team_assignment: 'random_flat' }],
    ['singles', { team_size: 1 }],
  ])('hides and omits the default pool for %s', async (_case, overrides) => {
    const posts = await submitNewPlayer({
      ok: true,
      body: {
        data: {
          id: 'entry-1', event_id: 'event-1', player_id: 'new-player', created_at: '2026-10-08T00:00:00Z', payment_type: null,
          player: { id: 'new-player', full_name: 'Sam Chains', player_number: 42, default_pool: 'B' },
        },
      },
    }, undefined, overrides);

    expect(await screen.findByText('Sam Chains')).toBeTruthy();
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0][1]!.body as string)).toEqual({ name: 'Sam Chains', email: 'sam@example.com' });
  });

  it('goes back to Pool B after the dialog is dismissed', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [] }) }) as unknown as typeof fetch;
    render(<PlayerManagement event={event} isAdmin />);
    const dialog = await openNewPlayerForm();
    expect(poolSelect(dialog).value).toBe('B');
    fireEvent.change(poolSelect(dialog), { target: { value: 'A' } });
    expect(poolSelect(dialog).value).toBe('A');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(poolSelect(await openNewPlayerForm()).value).toBe('B');
  });

  it.each([
    [true, 'Are you sure you want to remove this player from the event? Their qualification frames are deleted too.'],
    [false, 'Are you sure you want to remove this player from the event?'],
  ])('warns about deleted frames when removing a player (qualification: %s)', (qualification, message) => {
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(false);
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) as unknown as typeof fetch;
    const entry = {
      id: 'entry-1', event_id: 'event-1', player_id: 'p1', created_at: '2026-10-08T00:00:00Z', payment_type: null,
      player: { id: 'p1', full_name: 'Jo Putter', player_number: 3, default_pool: 'B' },
    };
    render(<PlayerManagement event={{ ...event, qualification_round_enabled: qualification, players: [entry] } as unknown as EventWithDetails} isAdmin />);

    const row = screen.getByText('Jo Putter').closest('tr')!;
    fireEvent.click(within(row).getAllByRole('button').at(-1)!);
    expect(confirmSpy).toHaveBeenCalledWith(message);
    confirmSpy.mockRestore();
  });

  it.each([
    [true, undefined, 'Removing them also deletes their payment and their payout entry. Their qualification frames are deleted too. Remove them anyway?'],
    [false, false, 'Removing them also deletes their payment. Remove them anyway?'],
  ])('marks a substituted-out entry and warns what removing it deletes (qualification: %s)', (qualification, counts, warning) => {
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(false);
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) as unknown as typeof fetch;
    const entry = (id: string, name: string) => ({
      id, event_id: 'event-1', player_id: `p-${id}`, created_at: '2026-10-08T00:00:00Z', payment_type: 'cash', counts_toward_payout: counts,
      player: { id: `p-${id}`, full_name: name, player_number: null, default_pool: 'B' },
    });
    render(<PlayerManagement event={{
      ...event, qualification_round_enabled: qualification, players: [entry('out', 'Sam Out'), entry('in', 'Jo Putter')], substituted_out_ids: ['out'],
    } as unknown as EventWithDetails} isAdmin />);

    expect(screen.getAllByText('Substituted out')).toHaveLength(1);
    const row = screen.getByText('Sam Out').closest('tr')!;
    expect(row).toHaveTextContent('Substituted out');
    fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
    expect(confirmSpy).toHaveBeenCalledWith(`Sam Out was substituted out and already stays out of the draw. ${warning}`);
    confirmSpy.mockRestore();
  });

  it('lists nobody and reports the failure when the request fails', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    const posts = await submitNewPlayer({ ok: false, body: { error: 'Internal Server Error' } }, 'A');

    await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(1));
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('Failed to create new player') }));
    expect(posts).toHaveLength(1);
    expect(screen.queryByText('Sam Chains')).toBeNull();

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText(/Full Name/)).toHaveValue('Sam Chains');
    expect(within(dialog).getByLabelText(/Email/)).toHaveValue('sam@example.com');
    expect(poolSelect(dialog).value).toBe('A');
    expect(within(dialog).getByRole('button', { name: 'Add Player' })).toBeEnabled();
    consoleError.mockRestore();
  });

  it.each(['Back to search', 'Cancel'])('goes back to Pool B after leaving the form with %s', async (button) => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [] }) }) as unknown as typeof fetch;
    render(<PlayerManagement event={event} isAdmin />);
    const dialog = await openNewPlayerForm();
    fireEvent.change(poolSelect(dialog), { target: { value: 'A' } });
    fireEvent.click(within(dialog).getByRole('button', { name: button }));

    await searchAndOpenForm(dialog);
    expect(poolSelect(dialog).value).toBe('B');
  });

  describe('when a create request finishes after its form was left', () => {
    const entry = {
      id: 'entry-1', event_id: 'event-1', player_id: 'new-player', created_at: '2026-10-08T00:00:00Z', payment_type: null,
      player: { id: 'new-player', full_name: 'Sam Chains', player_number: 42, default_pool: 'B' },
    };

    const fillAndSubmit = async (dialog: HTMLElement, name: string) => {
      fireEvent.change(within(dialog).getByLabelText(/Full Name/), { target: { value: name } });
      fireEvent.change(within(dialog).getByLabelText(/Email/), { target: { value: 'sam@example.com' } });
      await act(async () => {
        fireEvent.click(within(dialog).getByRole('button', { name: 'Add Player' }));
      });
    };

    it.each([
      ['the dialog', true],
      ['the dialog', false],
      ['the inner form', true],
      ['the inner form', false],
    ])('leaves the new form alone after reopening %s (request ok: %s)', async (reopened, ok) => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
      const pending: Array<(response: unknown) => void> = [];
      global.fetch = jest.fn((url: string) =>
        url.startsWith('/api/players/search')
          ? Promise.resolve({ ok: true, json: async () => ({ results: [] }) })
          : new Promise((resolve) => pending.push(resolve))
      ) as unknown as typeof fetch;
      render(<PlayerManagement event={event} isAdmin />);

      let dialog = await openNewPlayerForm();
      await fillAndSubmit(dialog, 'Sam Chains');
      if (reopened === 'the dialog') {
        fireEvent.keyDown(dialog, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        dialog = await openNewPlayerForm();
      } else {
        fireEvent.click(within(dialog).getByRole('button', { name: 'Back to search' }));
        await searchAndOpenForm(dialog);
      }
      fireEvent.change(poolSelect(dialog), { target: { value: 'A' } });
      await fillAndSubmit(dialog, 'Jo Putter');
      expect(pending).toHaveLength(2);

      await act(async () => {
        pending[0]({ ok, json: async () => (ok ? { data: entry } : { error: 'nope' }) });
      });

      expect(screen.getByRole('dialog')).toBe(dialog);
      expect(within(dialog).getByLabelText(/Full Name/)).toHaveValue('Jo Putter');
      expect(poolSelect(dialog).value).toBe('A');
      expect(within(dialog).getByRole('button', { name: 'Add Player' })).toBeDisabled();
      expect(screen.queryAllByText('Sam Chains')).toHaveLength(ok ? 1 : 0);
      expect(mockToast).toHaveBeenCalledTimes(ok ? 0 : 1);
      consoleError.mockRestore();
    });
  });
});
