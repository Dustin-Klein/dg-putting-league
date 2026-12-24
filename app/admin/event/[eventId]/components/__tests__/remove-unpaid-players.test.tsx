import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { EventWithDetails } from '@/lib/types/event';
import { PlayerManagement } from '../player-management';

const mockToast = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const channel = { on: () => channel, subscribe: () => channel, unsubscribe: jest.fn() };
    return { channel: () => channel };
  },
}));
jest.mock('../event-handicap', () => ({ EntryZoneCell: () => null, ZoneLadderChip: () => null }));

const entry = (id: string, name: string, payment: string | null, number = 1) => ({
  id, event_id: 'event-1', player_id: `p-${id}`, created_at: '2026-10-08T00:00:00Z', payment_type: payment,
  player: { id: `p-${id}`, full_name: name, player_number: number, default_pool: 'B' },
});

const makeEvent = (overrides: object = {}) => ({
  id: 'event-1', league_id: 'league-1', status: 'pre-bracket',
  qualification_round_enabled: false, handicap_enabled: false, team_size: 2, team_assignment: 'random_pairing',
  players: [
    entry('jo', 'Jo Putter', null, 52), entry('cash', 'Cass Cash', 'cash'), entry('waived', 'Wes Waived', 'waived'),
    entry('blake', 'Blake Ortiz', null, 31), entry('out', 'Sam Out', null),
  ],
  substituted_out_ids: ['out'],
  ...overrides,
}) as unknown as EventWithDetails;

const UNCONFIRMED = 'Couldn’t confirm the removal. Try again, or close this to see the current list.';

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const listedNames = () => within(screen.getByRole('list', { name: 'Players to remove' })).getAllByRole('listitem').map((li) => li.textContent);
const inTable = (name: string) => screen.queryAllByText(name).filter((el) => el.closest('tr')).length > 0;

const fetchMock = jest.fn();
const deletes = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE');
const removedResponse = (removedIds: string[]) => ({ ok: true, json: async () => ({ success: true, data: { removedIds } }) });

beforeEach(() => {
  jest.clearAllMocks();
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({}) });
  global.fetch = fetchMock as unknown as typeof fetch;
  // jsdom doesn't implement it and Radix Select calls it.
  Element.prototype.scrollIntoView = jest.fn();
});

function openDialog(event = makeEvent(), props: Partial<React.ComponentProps<typeof PlayerManagement>> = {}) {
  const view = render(<PlayerManagement event={event} isAdmin {...props} />);
  fireEvent.click(button('Remove unpaid (2)'));
  return view;
}

const confirm = () => act(async () => { fireEvent.click(button(/^Remove \d+ players?$/)); });

it.each<[string, boolean, object]>([
  ['a viewer who is not an admin', false, {}],
  ['an event that is not in pre-bracket', true, { status: 'created' }],
  ['a roster where only a substituted-out entry is unpaid', true, { players: [entry('a', 'A', 'cash'), entry('out', 'Sam Out', null)] }],
])('is not offered to %s', (_case, isAdmin, overrides) => {
  render(<PlayerManagement event={makeEvent(overrides)} isAdmin={isAdmin} />);
  expect(screen.queryByRole('button', { name: /Remove unpaid/ })).toBeNull();
});

it('counts every unpaid player whatever the filter shows', () => {
  render(<PlayerManagement event={makeEvent()} isAdmin />);
  fireEvent.change(screen.getByPlaceholderText('Filter players...'), { target: { value: 'Cass' } });
  expect(button('Remove unpaid (2)')).toBeEnabled();
});

it('lists the unpaid players and mentions frames only with a qualification round', async () => {
  const { unmount } = openDialog();
  expect(screen.getByRole('dialog', { name: 'Remove 2 unpaid players?' })).not.toHaveTextContent('Qualification frames');
  expect(listedNames()).toEqual(['Blake Ortiz#31', 'Jo Putter#52']);
  unmount();
  openDialog(makeEvent({ qualification_round_enabled: true }));
  await act(async () => {});
  expect(screen.getByRole('dialog')).toHaveTextContent('Qualification frames of the removed players are deleted too.');
});

it('uses the singular for one player', () => {
  render(<PlayerManagement event={makeEvent({ players: [entry('jo', 'Jo Putter', null)] })} isAdmin />);
  fireEvent.click(button('Remove unpaid (1)'));
  expect(screen.getByRole('dialog', { name: 'Remove 1 unpaid player?' })).toBeInTheDocument();
  expect(button('Remove 1 player')).toBeInTheDocument();
});

it('removes the listed players and updates the roster', async () => {
  const onPlayersUpdate = jest.fn();
  const onRefresh = jest.fn();
  fetchMock.mockResolvedValue(removedResponse(['jo', 'blake']));
  openDialog(makeEvent(), { onPlayersUpdate, onRefresh });
  await confirm();

  expect(deletes()).toHaveLength(1);
  expect(deletes()[0][0]).toBe('/api/event/event-1/players');
  expect(JSON.parse(deletes()[0][1].body)).toEqual({ eventPlayerIds: ['blake', 'jo'] });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onPlayersUpdate.mock.lastCall[0].map((p: { id: string }) => p.id)).toEqual(['cash', 'waived', 'out']);
  expect(screen.queryByRole('button', { name: /Remove unpaid/ })).toBeNull();
  expect(mockToast).toHaveBeenCalledWith({ title: '2 players removed' });
  expect(onRefresh).not.toHaveBeenCalled();
});

it('submits only the players it listed when the roster changes while it is open', async () => {
  const event = makeEvent();
  const { rerender } = openDialog(event);
  rerender(<PlayerManagement event={{ ...event, players: [...event.players, entry('late', 'Late Arrival', null)] } as unknown as EventWithDetails} isAdmin />);
  expect(listedNames()).toEqual(['Blake Ortiz#31', 'Jo Putter#52']);
  fetchMock.mockResolvedValue(removedResponse(['jo', 'blake']));
  await confirm();
  expect(JSON.parse(deletes()[0][1].body)).toEqual({ eventPlayerIds: ['blake', 'jo'] });
  expect(inTable('Late Arrival')).toBe(true);
});

it('keeps players the server kept, says so and refreshes', async () => {
  const onRefresh = jest.fn();
  fetchMock.mockResolvedValue(removedResponse(['jo']));
  openDialog(makeEvent(), { onRefresh });
  await confirm();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(inTable('Jo Putter')).toBe(false);
  expect(inTable('Blake Ortiz')).toBe(true);
  expect(mockToast).toHaveBeenCalledWith({
    title: '1 of 2 players removed', description: 'The rest were marked paid or removed on another device.',
  });
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

it.each([
  ['a server error', () => Promise.resolve({ ok: false, status: 500, json: async () => ({ error: 'Event not found' }) }), 'Event not found'],
  ['a dropped connection', () => Promise.reject(new TypeError('Failed to fetch')), UNCONFIRMED],
  ['a gateway error page', () => Promise.resolve({ ok: false, status: 502, json: async () => { throw new SyntaxError('Unexpected token <'); } }), UNCONFIRMED],
])('keeps the dialog open and the roster unchanged after %s', async (_case, respond, message) => {
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  fetchMock.mockImplementation(respond);
  const onRefresh = jest.fn();
  openDialog(makeEvent(), { onRefresh });
  await confirm();
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(button('Remove 2 players')).toBeEnabled();
  expect(inTable('Jo Putter')).toBe(true);
  expect(mockToast).not.toHaveBeenCalled();
  expect(onRefresh).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(button('Cancel')); });
  expect(onRefresh).toHaveBeenCalledTimes(1);
  consoleError.mockRestore();
});

it('blocks a second submit and closing while the request runs', async () => {
  let respond!: (value: unknown) => void;
  fetchMock.mockReturnValue(new Promise((resolve) => { respond = resolve; }));
  openDialog();
  await confirm();
  expect(button('Remove 2 players')).toBeDisabled();
  expect(button('Cancel')).toBeDisabled();
  await confirm();
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(deletes()).toHaveLength(1);
  await act(async () => respond(removedResponse(['jo', 'blake'])));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('is disabled while a payment change is being saved', async () => {
  let respond!: (value: unknown) => void;
  fetchMock.mockReturnValue(new Promise((resolve) => { respond = resolve; }));
  render(<PlayerManagement event={makeEvent()} isAdmin />);
  const row = screen.getByText('Cass Cash').closest('tr')!;
  fireEvent.keyDown(within(row).getByRole('combobox'), { key: 'Enter' });
  await act(async () => { fireEvent.click(await screen.findByRole('option', { name: 'Not paid' })); });

  expect(button('Remove unpaid (3)')).toBeDisabled();
  await act(async () => respond({ ok: true, json: async () => ({}) }));
  expect(button('Remove unpaid (3)')).toBeEnabled();
});

it('says nobody was removed when the server kept everyone', async () => {
  const onRefresh = jest.fn();
  fetchMock.mockResolvedValue(removedResponse([]));
  openDialog(makeEvent(), { onRefresh });
  await confirm();
  expect(mockToast).toHaveBeenCalledWith({
    title: 'No players removed', description: 'They were marked paid or removed on another device.',
  });
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

it('shows why the server refused and refreshes only once the dialog is closed', async () => {
  const onRefresh = jest.fn();
  const message = 'The bracket has already started, so players can’t be removed anymore';
  fetchMock.mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: message }) });
  openDialog(makeEvent(), { onRefresh });
  await confirm();
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(onRefresh).not.toHaveBeenCalled();
  fireEvent.click(button('Cancel'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

describe('focus after closing', () => {
  const heading = () => screen.getByRole('heading', { name: 'Players' });

  it.each([
    ['Escape', () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })],
    ['Cancel', () => fireEvent.click(button('Cancel'))],
    ['the X', () => fireEvent.click(button('Close'))],
  ])('returns to the button after %s', async (_how, dismiss) => {
    openDialog();
    dismiss();
    await waitFor(() => expect(button('Remove unpaid (2)')).toHaveFocus());
  });

  it('moves to the heading when the removal takes the button away', async () => {
    fetchMock.mockResolvedValue(removedResponse(['jo', 'blake']));
    openDialog();
    await confirm();
    await waitFor(() => expect(heading()).toHaveFocus());
  });

  it('stays on the heading when the refresh after a partial removal takes the button away', async () => {
    fetchMock.mockResolvedValue(removedResponse(['jo']));
    const { rerender } = openDialog();
    await confirm();
    expect(button('Remove unpaid (1)')).toBeInTheDocument();
    await waitFor(() => expect(heading()).toHaveFocus());
    rerender(<PlayerManagement event={makeEvent({ players: [entry('blake', 'Blake Ortiz', 'cash')] })} isAdmin />);
    expect(screen.queryByRole('button', { name: /Remove unpaid/ })).toBeNull();
    expect(heading()).toHaveFocus();
  });
});

it.each([
  ['a refusal without a JSON body', 403, UNCONFIRMED],
  ['a success without a readable body', 200, UNCONFIRMED],
])('reports %s and refreshes on close', async (_case, status, message) => {
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  const onRefresh = jest.fn();
  fetchMock.mockResolvedValue({ ok: status < 400, status, json: async () => { throw new SyntaxError('Unexpected token <'); } });
  openDialog(makeEvent(), { onRefresh });
  await confirm();
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(mockToast).not.toHaveBeenCalled();
  expect(onRefresh).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(button('Cancel')); });
  expect(onRefresh).toHaveBeenCalledTimes(1);
  consoleError.mockRestore();
});

it.each([
  ['succeeds', false],
  ['fails', true],
])('holds roster edits until a refresh of a stale roster %s', async (_case, fails) => {
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  let settle!: () => void;
  const onRefresh = jest.fn(() => new Promise<void>((resolve, reject) => {
    settle = () => (fails ? reject(new Error('offline')) : resolve());
  }));
  fetchMock.mockResolvedValue(removedResponse(['jo']));
  openDialog(makeEvent(), { onRefresh });
  await confirm();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Players' })).toHaveFocus());

  const controls = () => {
    const row = within(screen.getByText('Blake Ortiz').closest('tr')!);
    return [button('Remove unpaid (1)'), button('Add Player'), row.getByRole('combobox'), row.getByRole('button', { name: 'Remove' })];
  };
  controls().forEach((control) => expect(control).toBeDisabled());
  await act(async () => settle());
  controls().forEach((control) => expect(control).toBeEnabled());
  expect(screen.getByRole('heading', { name: 'Players' })).toHaveFocus();
  consoleError.mockRestore();
});

describe('while adds and removals are being saved', () => {
  let pending: Array<{ method: string; url: string; respond: (body: unknown, ok?: boolean) => Promise<void> }>;
  let consoleError: jest.SpyInstance;
  let confirmSpy: jest.SpyInstance;
  const sam = { id: 'p-sam', full_name: 'Sam Chains', player_number: 42 };

  beforeEach(() => {
    jest.useFakeTimers();
    pending = [];
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.startsWith('/api/players/search')) return Promise.resolve({ ok: true, json: async () => ({ results: [sam] }) });
      return new Promise((resolve) => pending.push({
        method: init!.method!, url,
        respond: (body, ok = true) => act(async () => resolve({ ok, json: async () => body })),
      }));
    });
    render(<PlayerManagement event={makeEvent()} isAdmin />);
  });
  afterEach(() => {
    jest.useRealTimers();
    consoleError.mockRestore();
    confirmSpy.mockRestore();
  });

  const removeUnpaid = () => screen.getByRole('button', { name: /^Remove unpaid/, hidden: true });
  const removeRow = (name: string) =>
    act(async () => { fireEvent.click(within(screen.getByText(name).closest('tr')!).getByRole('button', { name: 'Remove' })); });

  async function search() {
    fireEvent.click(button('Add Player'));
    fireEvent.change(screen.getByPlaceholderText('Search players...'), { target: { value: 'Sam' } });
    await act(async () => { jest.advanceTimersByTime(300); });
  }
  async function addExisting() {
    await search();
    await act(async () => { fireEvent.click(screen.getByText('Sam Chains')); });
  }
  async function createNew() {
    await search();
    fireEvent.click(button('Add New Player'));
    fireEvent.change(screen.getByLabelText(/Full Name/), { target: { value: 'New Person' } });
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'new@example.com' } });
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add Player' })); });
  }

  it('waits for an added player', async () => {
    await addExisting();
    expect(pending.map(({ method, url }) => [method, url])).toEqual([['POST', '/api/event/event-1/players/p-sam']]);
    expect(removeUnpaid()).toBeDisabled();
    await pending[0].respond({ data: entry('sam', 'Sam Chains', null, 42) });
    expect(removeUnpaid()).toBeEnabled();
    expect(removeUnpaid()).toHaveTextContent('Remove unpaid (3)');
  });

  it.each([['succeeds', true], ['fails', false]])('waits for a new player whose form was closed, until the request %s', async (_case, ok) => {
    await createNew();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await act(async () => { jest.runOnlyPendingTimers(); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(removeUnpaid()).toBeDisabled();
    await pending[0].respond(ok ? { data: entry('new', 'New Person', null, 43) } : { error: 'nope' }, ok);
    expect(removeUnpaid()).toBeEnabled();
    expect(removeUnpaid()).toHaveTextContent(`Remove unpaid (${ok ? 3 : 2})`);
  });

  it.each([['succeeds', true], ['fails', false]])('waits for a single removal until it %s', async (_case, ok) => {
    await removeRow('Jo Putter');
    expect(removeUnpaid()).toBeDisabled();
    await pending[0].respond({}, ok);
    expect(removeUnpaid()).toBeEnabled();
    expect(removeUnpaid()).toHaveTextContent(`Remove unpaid (${ok ? 1 : 2})`);
  });

  it('stays available when a removal is not confirmed', async () => {
    confirmSpy.mockReturnValue(false);
    await removeRow('Jo Putter');
    expect(pending).toHaveLength(0);
    expect(removeUnpaid()).toBeEnabled();
  });

  it('waits for the last of several overlapping requests', async () => {
    await removeRow('Cass Cash');
    await addExisting();
    expect(pending).toHaveLength(2);
    await pending[1].respond({ data: entry('sam', 'Sam Chains', null, 42) });
    expect(removeUnpaid()).toBeDisabled();
    await pending[0].respond({}, false);
    expect(removeUnpaid()).toBeEnabled();
  });
});

it.each([
  ['none', [], { title: 'No one left to remove', description: 'They were already removed or marked paid.' }],
  ['some', ['jo'], { title: '1 of 2 players removed', description: 'The rest were already removed or marked paid.' }],
  ['all', ['jo', 'blake'], { title: '2 players removed' }],
])('retries after an unconfirmed attempt and fits the wording when it removes %s', async (_case, removedIds, message) => {
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  const onRefresh = jest.fn();
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(removedResponse(removedIds));
  openDialog(makeEvent(), { onRefresh });
  await confirm();
  expect(screen.getByRole('alert')).toHaveTextContent(UNCONFIRMED);
  await confirm();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(mockToast.mock.calls).toEqual([[message]]);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  consoleError.mockRestore();
});
