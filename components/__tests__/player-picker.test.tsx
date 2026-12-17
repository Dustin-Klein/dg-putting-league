import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PlayerPicker } from '../player-picker';

describe('PlayerPicker', () => {
  it('sends the event id with the default pool when creating a player', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ playerId: 'new-player' }) });
    global.fetch = fetchMock as unknown as typeof fetch;
    const onChange = jest.fn();
    render(<PlayerPicker eventId="event-1" id="pick" label="Player" value={null} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'New player' }));
    fireEvent.change(screen.getByLabelText("New player's full name"), { target: { value: 'Sam Chains' } });
    fireEvent.change(screen.getByLabelText("New player's email"), { target: { value: 'sam@example.com' } });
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
});
