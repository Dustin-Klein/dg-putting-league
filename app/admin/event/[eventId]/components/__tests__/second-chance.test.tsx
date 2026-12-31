import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { EventWithDetails, SecondChanceRoster } from '@/lib/types/event';
import { SecondChanceRosterPanel } from '../second-chance';

const mockToast = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const ann = { player_id: 'ann', full_name: 'Ann Lee' };
const bob = { player_id: 'bob', full_name: 'Bob Roy' };

const roster = (overrides: Partial<SecondChanceRoster> = {}) => ({
  parent_event_id: 'main',
  parent_status: 'bracket',
  status: 'pre-bracket',
  pending: [ann],
  declined: [bob],
  not_eliminated: [],
  can_sync: true,
  ...overrides,
}) as SecondChanceRoster;

const event = (players: unknown[] = []) =>
  ({ id: 'second', parent_event_id: 'main', status: 'pre-bracket', players }) as unknown as EventWithDetails;

const ok = (body: unknown) => ({ ok: true, json: async () => body });
const failed = (error: string) => ({ ok: false, json: async () => ({ error }) });

/** A response the test settles itself. */
function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

const mockFetch = jest.fn();
const onPlayersAdded = jest.fn();
const button = (name: string) => screen.getByRole('button', { name });
const listed = (name: string) => within(screen.getByRole('list', { name }));

async function renderPanel(initial = roster()) {
  mockFetch.mockResolvedValueOnce(ok(initial));
  const view = render(<SecondChanceRosterPanel event={event()} onPlayersAdded={onPlayersAdded} />);
  await screen.findByText(/still in bracket play/);
  return view;
}

describe('SecondChanceRosterPanel', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    global.fetch = mockFetch as unknown as typeof fetch;
  });

  it('has no heading when everyone is still interested', async () => {
    await renderPanel(roster({ declined: [] }));
    expect(button('Add Ann Lee')).toBeInTheDocument();
    expect(screen.queryByText('Not interested:')).not.toBeInTheDocument();
  });

  it('shows no lists once the bracket has started', async () => {
    await renderPanel(roster({ status: 'bracket', can_sync: false, pending: [], declined: [] }));
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText(/No knocked-out players/)).not.toBeInTheDocument();
  });

  it('adds a player marked not interested', async () => {
    await renderPanel();
    mockFetch.mockResolvedValueOnce(ok({ ...roster({ declined: [] }), added: 1 }));
    fireEvent.click(button('Add Bob Roy'));

    await waitFor(() => expect(screen.queryByText('Not interested:')).not.toBeInTheDocument());
    expect(mockFetch).toHaveBeenLastCalledWith('/api/event/second/second-chance/roster', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ player_id: 'bob' }),
    }));
    expect(onPlayersAdded).toHaveBeenCalledTimes(1);
  });

  it('puts a player back, with every button disabled meanwhile', async () => {
    await renderPanel();
    const request = deferred();
    mockFetch.mockReturnValueOnce(request.promise);
    fireEvent.click(button('Put back Bob Roy'));

    expect(mockFetch).toHaveBeenLastCalledWith('/api/event/second/second-chance/declines/bob', { method: 'DELETE' });
    for (const name of ['Add Ann Lee', 'Add Bob Roy', 'Put back Bob Roy']) expect(button(name)).toBeDisabled();

    await act(async () => request.resolve(ok(roster({ pending: [ann, bob], declined: [] }))));
    expect(listed('Knocked-out players').getByRole('button', { name: 'Add Bob Roy' })).toBeEnabled();
    expect(screen.queryByText('Not interested:')).not.toBeInTheDocument();
    expect(mockToast).toHaveBeenCalledWith({ title: 'Put Bob Roy back on the knocked-out list' });
    expect(onPlayersAdded).not.toHaveBeenCalled();
  });

  it('does not claim a player is back on the knocked-out list when they are not', async () => {
    await renderPanel();
    mockFetch.mockResolvedValueOnce(ok(roster({ declined: [] })));
    fireEvent.click(button('Put back Bob Roy'));

    await waitFor(() => expect(mockToast).toHaveBeenCalledWith({ title: 'Bob Roy is no longer marked not interested' }));
    expect(mockToast).toHaveBeenCalledTimes(1);
  });

  it.each(['Add Bob Roy', 'Put back Bob Roy'])('shows the error and reloads the roster when "%s" fails', async (name) => {
    await renderPanel();
    mockFetch
      .mockResolvedValueOnce(failed('Too late'))
      .mockResolvedValueOnce(ok(roster({ pending: [], declined: [ann, bob] })));
    fireEvent.click(button(name));

    await waitFor(() => expect(listed('Players not interested').getByRole('button', { name: 'Add Ann Lee' })).toBeEnabled());
    expect(mockToast).toHaveBeenCalledWith({ title: 'Error', description: 'Too late' });
    expect(mockFetch).toHaveBeenLastCalledWith('/api/event/second/second-chance/roster');
    expect(button('Put back Bob Roy')).toBeEnabled();
  });

  it.each(['Add Bob Roy', 'Put back Bob Roy'])('keeps buttons disabled until the roster reloads after "%s" fails', async (name) => {
    await renderPanel();
    const reload = deferred();
    mockFetch.mockResolvedValueOnce(failed('Too late')).mockReturnValueOnce(reload.promise);
    fireEvent.click(button(name));

    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(3));
    await act(async () => {});
    for (const each of ['Add Ann Lee', 'Add Bob Roy', 'Put back Bob Roy']) expect(button(each)).toBeDisabled();

    await act(async () => reload.resolve(ok(roster())));
    for (const each of ['Add Ann Lee', 'Add Bob Roy', 'Put back Bob Roy']) expect(button(each)).toBeEnabled();
  });

  it('ignores a roster read that finishes after a newer change', async () => {
    const { rerender } = await renderPanel();
    const slowRead = deferred();
    mockFetch.mockReturnValueOnce(slowRead.promise);
    rerender(<SecondChanceRosterPanel event={event([{}])} onPlayersAdded={onPlayersAdded} />);

    mockFetch.mockResolvedValueOnce(ok(roster({ pending: [ann, bob], declined: [] })));
    fireEvent.click(button('Put back Bob Roy'));
    await waitFor(() => expect(screen.queryByText('Not interested:')).not.toBeInTheDocument());

    await act(async () => slowRead.resolve(ok(roster())));
    expect(screen.queryByText('Not interested:')).not.toBeInTheDocument();
  });
});
