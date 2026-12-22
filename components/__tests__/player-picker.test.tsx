import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PlayerPicker } from '../player-picker';

const poolEvent = { id: 'event-1', team_size: 2, team_assignment: 'random_pairing', handicap_enabled: false } as const;

describe('PlayerPicker', () => {
  it('lists substituted-out players as disabled, whether or not search returns them', async () => {
    const pat = { id: 'pat', full_name: 'Pat Out', player_number: 4 };
    const patty = { id: 'patty', full_name: 'Patty In', player_number: 5 };
    const patrick = { id: 'patrick', full_name: 'Patrick Out', player_number: null };
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [pat, patty] }) }) as unknown as typeof fetch;
    const onChange = jest.fn();
    render(<PlayerPicker event={poolEvent} id="pick" label="Player" value={null} substitutedOut={[pat, patrick]} onChange={onChange} />);

    expect(screen.queryByText('Pat Out')).toBeNull();
    fireEvent.change(screen.getByLabelText('Player'), { target: { value: 'pat' } });
    fireEvent.click(await screen.findByRole('button', { name: /Patty In/ }));
    expect(onChange).toHaveBeenCalledWith(patty);

    for (const name of ['Pat Out', 'Patrick Out']) {
      const row = screen.getByRole('button', { name: new RegExp(`${name}.*substituted out`) });
      expect((row as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(row);
    }
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('sends the event id with the default pool when creating a player', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ playerId: 'new-player' }) });
    global.fetch = fetchMock as unknown as typeof fetch;
    const onChange = jest.fn();
    render(<PlayerPicker event={poolEvent} id="pick" label="Player" value={null} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'New player' }));
    fireEvent.change(screen.getByLabelText("New player's full name"), { target: { value: 'Sam Chains' } });
    fireEvent.change(screen.getByLabelText("New player's email"), { target: { value: 'sam@example.com' } });
    expect(screen.getByRole('radio', { name: 'Pool B' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Pool A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create player' }));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ id: 'new-player', full_name: 'Sam Chains', player_number: null }));
    expect(fetchMock).toHaveBeenCalledWith('/api/players', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      name: 'Sam Chains',
      email: 'sam@example.com',
      default_pool: 'A',
      event_id: 'event-1',
    });
  });

  it.each([
    ['a handicap event', { handicap_enabled: true }],
    ['a flat random draw', { team_assignment: 'random_flat' as const }],
    ['singles', { team_size: 1 }],
  ])('hides and omits the default pool for %s', async (_case, overrides) => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ playerId: 'new-player' }) });
    global.fetch = fetchMock as unknown as typeof fetch;
    const onChange = jest.fn();
    render(<PlayerPicker event={{ ...poolEvent, ...overrides }} id="pick" label="Player" value={null} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'New player' }));
    expect(screen.queryByRole('radiogroup', { name: 'Default pool' })).toBeNull();
    fireEvent.change(screen.getByLabelText("New player's full name"), { target: { value: 'Sam Chains' } });
    fireEvent.change(screen.getByLabelText("New player's email"), { target: { value: 'sam@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create player' }));

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      name: 'Sam Chains',
      email: 'sam@example.com',
      event_id: 'event-1',
    });
  });
});
