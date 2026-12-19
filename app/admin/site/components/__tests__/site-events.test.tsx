import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SiteEventRow } from '@/lib/types/site-admin';
import { SiteEvents } from '../site-events';

// One function for every render, like the real module-level toast.
const mockToast = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));
const mockRouter = { replace: jest.fn(), push: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));

const LEAGUE_ID = '33333333-3333-4333-8333-333333333333';

const scheduled: SiteEventRow = {
  id: 'ev-1',
  leagueId: LEAGUE_ID,
  leagueName: 'Tuesday Putts',
  eventDate: '2026-12-22',
  location: 'Main St Brewery',
  status: 'pre-bracket',
  linkType: null,
  parentEventId: null,
  playerCount: 16,
  matchCount: 0,
  completedMatchCount: 0,
};
const live: SiteEventRow = {
  ...scheduled,
  id: 'ev-2',
  eventDate: '2026-12-15',
  status: 'bracket',
  linkType: 'second_chance',
  parentEventId: 'ev-0',
  matchCount: 14,
  completedMatchCount: 4,
};

type Reply = { status?: number; body: unknown };
type Handler = (url: string, init?: RequestInit) => Reply | Promise<Reply>;
let routes: Record<string, Handler>;
let fetchMock: jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  routes = {
    'GET /api/site-admin/events': () => ({ body: { events: [scheduled, live] } }),
    'GET /api/site-admin/leagues': () => ({ body: { leagues: [{ id: LEAGUE_ID, name: 'Tuesday Putts' }] } }),
    'GET /api/site-admin/access': () => ({ body: { isSiteAdmin: true, aal2: true } }),
  };
  fetchMock = jest.fn((url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
    const handler = routes[key];
    if (!handler) return Promise.reject(new Error(`unexpected ${key}`));
    return Promise.resolve(handler(url, init)).then(({ status = 200, body }) => ({
      ok: status < 400,
      status,
      json: () => Promise.resolve(body),
    }));
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

function eventCalls() {
  return fetchMock.mock.calls.filter(([url, init]) => !init?.method && url.startsWith('/api/site-admin/events'));
}

async function renderEvents(props: React.ComponentProps<typeof SiteEvents> = {}) {
  render(<SiteEvents {...props} />);
  return screen.findByRole('list', { name: 'Events' });
}

function row(label: string) {
  return screen.getByRole('link', { name: `Open event ${label}` }).closest('li') as HTMLElement;
}

it('lists events with status and counts, opening the coordinator event page', async () => {
  await renderEvents();
  const card = row('Tuesday Putts on 2026-12-15');
  expect(within(card).getByText('Bracket')).toBeInTheDocument();
  expect(within(card).getByText('Second chance')).toBeInTheDocument();
  expect(within(card).getByText('Main St Brewery · 16 players · 4/14 matches')).toBeInTheDocument();
  expect(within(card).getByRole('link', { name: /Open event/ })).toHaveAttribute('href', '/admin/event/ev-2');
});

it('offers edit only before the bracket starts', async () => {
  await renderEvents();
  expect(within(row('Tuesday Putts on 2026-12-22')).getByRole('button', { name: /Edit event/ })).toBeInTheDocument();
  const started = row('Tuesday Putts on 2026-12-15');
  expect(within(started).queryByRole('button', { name: /Edit event/ })).not.toBeInTheDocument();
  expect(within(started).getByRole('button', { name: /Delete event/ })).toBeInTheDocument();
});

it('sends filters to the server and validates the date range', async () => {
  await renderEvents({ initialLeagueId: LEAGUE_ID });
  expect(eventCalls()[0][0]).toBe(`/api/site-admin/events?leagueId=${LEAGUE_ID}`);

  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'completed' } });
  await waitFor(() => expect(eventCalls()).toHaveLength(2));
  expect(eventCalls()[1][0]).toBe(`/api/site-admin/events?status=completed&leagueId=${LEAGUE_ID}`);

  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-10' } });
  await waitFor(() => expect(eventCalls()).toHaveLength(3));
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-01' } });
  expect(await screen.findByText('The start date is after the end date.')).toBeInTheDocument();
  expect(eventCalls()).toHaveLength(3);

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  await waitFor(() => expect(eventCalls().at(-1)?.[0]).toBe('/api/site-admin/events'));
});

it('edits the date with the loaded values as expected, then refetches', async () => {
  routes['PATCH /api/site-admin/events/ev-1'] = () => ({ body: { ...scheduled, eventDate: '2026-12-29' } });
  await renderEvents();
  fireEvent.click(within(row('Tuesday Putts on 2026-12-22')).getByRole('button', { name: /Edit event/ }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2026-12-29' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'correction' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(eventCalls()).toHaveLength(2));
  const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
  expect(JSON.parse(patch[1].body)).toEqual({
    event_date: '2026-12-29',
    expected: { event_date: '2026-12-22', location: 'Main St Brewery' },
    reason: 'correction',
  });
});

it('shows why an edit was refused once the event started, with a reload', async () => {
  routes['PATCH /api/site-admin/events/ev-1'] = () => ({ status: 409, body: { error: 'Only events before bracket play can be edited.' } });
  await renderEvents();
  fireEvent.click(within(row('Tuesday Putts on 2026-12-22')).getByRole('button', { name: /Edit event/ }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Location (optional)'), { target: { value: '' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'cleanup' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  expect(await within(dialog).findByText('Only events before bracket play can be edited.')).toBeInTheDocument();
  const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
  expect(JSON.parse(patch[1].body)).toMatchObject({ location: null });
  expect(within(dialog).getByRole('button', { name: 'Reload' })).toBeInTheDocument();
});

it('deletes an event only after typing its date', async () => {
  routes['DELETE /api/site-admin/events/ev-2'] = () => ({ body: { deleted: true } });
  await renderEvents();
  fireEvent.click(within(row('Tuesday Putts on 2026-12-15')).getByRole('button', { name: /Delete event/ }));
  const dialog = await screen.findByRole('dialog');
  const submit = within(dialog).getByRole('button', { name: 'Delete event' });
  expect(within(dialog).getByText(/You can restore it from Deleted\./)).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'cleanup' } });
  fireEvent.change(within(dialog).getByLabelText('Event date'), { target: { value: '2026-12-16' } });
  expect(submit).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('Event date'), { target: { value: '2026-12-15' } });
  fireEvent.click(submit);

  await waitFor(() => expect(eventCalls()).toHaveLength(2));
  const del = fetchMock.mock.calls.find(([, init]) => init?.method === 'DELETE')!;
  expect(del[0]).toBe('/api/site-admin/events/ev-2');
  expect(JSON.parse(del[1].body)).toEqual({ reason: 'cleanup', confirmDate: '2026-12-15' });
});

function holdEvents() {
  const held: { url: string; release: (events: SiteEventRow[]) => void }[] = [];
  routes['GET /api/site-admin/events'] = (url) =>
    new Promise<Reply>((resolve) => held.push({ url, release: (events) => resolve({ body: { events } }) }));
  return held;
}

it('hides rows, actions and the count until results for the new filters arrive', async () => {
  await renderEvents();
  const held = holdEvents();
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'completed' } });

  expect(screen.queryByRole('list', { name: 'Events' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Delete event/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/2 events/)).not.toBeInTheDocument();
  expect(screen.getByText('Loading events…')).toBeInTheDocument();

  await act(async () => held[0].release([]));
  expect(screen.getByText('No events match these filters')).toBeInTheDocument();
  expect(screen.getByText('0 events match these filters')).toBeInTheDocument();
});

it('ignores a response for filters that were changed or made invalid', async () => {
  await renderEvents();
  const held = holdEvents();
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'created' } });
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'bracket' } });
  await waitFor(() => expect(held).toHaveLength(2));

  // The older request answers last; only the latest filters may show rows.
  await act(async () => held[1].release([live]));
  await act(async () => held[0].release([scheduled]));
  expect(within(screen.getByRole('list', { name: 'Events' })).getAllByRole('listitem')).toHaveLength(1);
  expect(screen.getByRole('link', { name: 'Open event Tuesday Putts on 2026-12-15' })).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-10' } });
  await waitFor(() => expect(held).toHaveLength(3));
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-01' } });
  expect(screen.queryByRole('list', { name: 'Events' })).not.toBeInTheDocument();
  await act(async () => held[2].release([scheduled, live]));
  expect(screen.queryByRole('list', { name: 'Events' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Delete event/ })).not.toBeInTheDocument();
});

it('keeps the opened event as the edit baseline when a refresh lands mid-edit', async () => {
  routes['DELETE /api/site-admin/events/ev-2'] = () => ({ body: { deleted: true } });
  routes['PATCH /api/site-admin/events/ev-1'] = () => ({ body: scheduled });
  await renderEvents();
  const held = holdEvents();
  // A delete elsewhere on the page triggers a refresh that is held.
  fireEvent.click(within(row('Tuesday Putts on 2026-12-15')).getByRole('button', { name: /Delete event/ }));
  let dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'cleanup' } });
  fireEvent.change(within(dialog).getByLabelText('Event date'), { target: { value: '2026-12-15' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete event' }));
  await waitFor(() => expect(held).toHaveLength(1));

  fireEvent.click(within(row('Tuesday Putts on 2026-12-22')).getByRole('button', { name: /Edit event/ }));
  dialog = await screen.findByRole('dialog');
  await act(async () => held[0].release([{ ...scheduled, location: 'New Hall' }]));
  expect(within(dialog).getByLabelText('Location (optional)')).toHaveValue('Main St Brewery');
  fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2026-12-29' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'correction' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true));
  const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
  expect(JSON.parse(patch[1].body)).toEqual({
    event_date: '2026-12-29',
    expected: { event_date: '2026-12-22', location: 'Main St Brewery' },
    reason: 'correction',
  });
});

it('shows a retryable error when new filters fail instead of spinning on the old results', async () => {
  await renderEvents();
  routes['GET /api/site-admin/events'] = () => ({ status: 500, body: { error: 'Internal server error' } });
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'completed' } });

  expect(await screen.findByRole('alert')).toHaveTextContent('Internal server error');
  expect(mockToast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't refresh events" }));
  expect(screen.queryByText('Loading events…')).not.toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Events' })).not.toBeInTheDocument();

  routes['GET /api/site-admin/events'] = () => ({ body: { events: [] } });
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('No events match these filters')).toBeInTheDocument();
  expect(eventCalls().at(-1)?.[0]).toBe('/api/site-admin/events?status=completed');
});

it('keeps the current rows with a warning when a refresh of the same filters fails', async () => {
  routes['DELETE /api/site-admin/events/ev-2'] = () => ({ body: { deleted: true } });
  await renderEvents();
  routes['GET /api/site-admin/events'] = () => ({ status: 429, body: { error: 'Too many requests' } });
  fireEvent.click(within(row('Tuesday Putts on 2026-12-15')).getByRole('button', { name: /Delete event/ }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'cleanup' } });
  fireEvent.change(within(dialog).getByLabelText('Event date'), { target: { value: '2026-12-15' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete event' }));
  expect(await screen.findByText(/Couldn't refresh: Too many requests/)).toBeInTheDocument();
  expect(screen.getByRole('list', { name: 'Events' })).toBeInTheDocument();
  // Also surfaced where the person is working, not only in the banner above the list.
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({ title: "Couldn't refresh events", description: 'Too many requests', variant: 'destructive' })
  );
});
