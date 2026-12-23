import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SiteLeagueRow } from '@/lib/types/site-admin';
import { SiteLeagues } from '../site-leagues';

const mockToast = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));
const mockRouter = { replace: jest.fn(), push: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));

const OWNER = '11111111-1111-4111-8111-111111111111';
const HELPER = '22222222-2222-4222-8222-222222222222';
const LEAGUE_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_ID = '44444444-4444-4444-8444-444444444444';

const tuesday: SiteLeagueRow = {
  id: LEAGUE_ID,
  name: 'Tuesday Putts',
  city: 'Austin',
  createdAt: '2026-01-01T00:00:00Z',
  owner: { userId: OWNER, email: 'owner@example.com', role: 'owner' },
  admins: [
    { userId: OWNER, email: 'owner@example.com', role: 'owner' },
    { userId: HELPER, email: 'helper@example.com', role: 'admin' },
  ],
  eventCount: 12,
  activeEventCount: 2,
  liveEventId: 'live-1',
  nextEventDate: '2026-12-22',
  lastEventDate: '2026-12-15',
  historyVerified: false,
  subscribed: false,
};
const chains: SiteLeagueRow = {
  ...tuesday,
  id: OTHER_ID,
  name: 'Chains Club',
  city: 'Denver',
  owner: null,
  admins: [],
  eventCount: 0,
  activeEventCount: 0,
  liveEventId: null,
  nextEventDate: null,
  lastEventDate: null,
};

type Reply = { status?: number; body: unknown };
type Handler = (init?: RequestInit) => Reply | Promise<Reply>;
let routes: Record<string, Handler>;
let fetchMock: jest.Mock;
let leagues: SiteLeagueRow[];

beforeEach(() => {
  jest.clearAllMocks();
  leagues = [chains, tuesday];
  routes = {
    'GET /api/site-admin/leagues': () => ({ body: { leagues } }),
    'GET /api/site-admin/access': () => ({ body: { isSiteAdmin: true, aal2: true } }),
  };
  fetchMock = jest.fn((url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    const handler = routes[key];
    if (!handler) return Promise.reject(new Error(`unexpected ${key}`));
    return Promise.resolve(handler(init)).then(({ status = 200, body }) => ({
      ok: status < 400,
      status,
      json: () => Promise.resolve(body),
    }));
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

function calls(key: string) {
  return fetchMock.mock.calls.filter(([url, init]) => `${init?.method ?? 'GET'} ${url}` === key);
}

function bodyOf(key: string, index = 0) {
  return JSON.parse(calls(key)[index][1].body);
}

async function renderList() {
  render(<SiteLeagues />);
  return screen.findByRole('list', { name: 'All leagues' });
}

function row(name: string) {
  return screen.getByRole('link', { name }).closest('li') as HTMLElement;
}

it('lists every league with owner, admins, events and dates, and opens the coordinator pages', async () => {
  await renderList();
  const card = row('Tuesday Putts');
  expect(within(card).getByText('Austin · 12 events')).toBeInTheDocument();
  expect(within(card).getByText('owner@example.com')).toBeInTheDocument();
  expect(within(card).getByText('helper@example.com')).toBeInTheDocument();
  expect(within(card).getByText('Live')).toBeInTheDocument();
  expect(within(card).getByText('Dec 22, 2026')).toBeInTheDocument();
  expect(within(card).getByRole('link', { name: 'Manage league Tuesday Putts' })).toHaveAttribute('href', `/admin/leagues/${LEAGUE_ID}`);
  expect(within(card).getByRole('link', { name: /Live event/ })).toHaveAttribute('href', '/admin/event/live-1');
  expect(within(row('Chains Club')).getByText('No owner')).toBeInTheDocument();
});

it.each([
  ['owner@example.com', 'owner@example.com'],
  [null, 'Account without email'],
  [' ', 'Account without email'],
])('links an owner with email %j to their row on the Owners tab', async (email, name) => {
  leagues = [chains, { ...tuesday, owner: { ...tuesday.owner!, email } }];
  await renderList();
  expect(within(row('Tuesday Putts')).getByRole('link', { name })).toHaveAttribute('href', `/admin/site/owners?ownerId=${OWNER}`);
  expect(within(row('Chains Club')).getByText('No owner').closest('a')).toBeNull();
});

it('filters by name or city', async () => {
  await renderList();
  fireEvent.change(screen.getByLabelText('Find a league'), { target: { value: 'denver' } });
  expect(screen.getByText('Showing 1 of 2 leagues')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Tuesday Putts' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Find a league'), { target: { value: 'zzz' } });
  fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
  expect(screen.getByRole('link', { name: 'Tuesday Putts' })).toBeInTheDocument();
});

it('edits only the changed field with the loaded values as expected, then refetches', async () => {
  routes[`PATCH /api/site-admin/leagues/${LEAGUE_ID}`] = () => ({ body: { ...tuesday, city: 'Round Rock' } });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  const save = within(dialog).getByRole('button', { name: 'Save changes' });

  fireEvent.change(within(dialog).getByLabelText('City (optional)'), { target: { value: ' Round Rock ' } });
  expect(save).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'organizer_request' } });
  fireEvent.click(save);

  await waitFor(() => expect(calls('GET /api/site-admin/leagues')).toHaveLength(2));
  expect(bodyOf(`PATCH /api/site-admin/leagues/${LEAGUE_ID}`)).toEqual({
    city: 'Round Rock',
    expected: { name: 'Tuesday Putts', city: 'Austin' },
    reason: 'organizer_request',
  });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it.each(['Tuesday\tPutts', 'Tuesday\u0085Putts', 'Tuesday\u2028Putts'])(
  'explains an invalid league name %j before submitting', async name => {
    await renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Tuesday Putts' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: name } });
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'correction' } });

    expect(within(dialog).getByText('League name must be 1–255 characters without control characters.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByRole('button', { name: 'Save changes' })).toBeDisabled();
  }
);

it('shows the friendly fallback for a generic invalid request', async () => {
  routes[`PATCH /api/site-admin/leagues/${LEAGUE_ID}`] = () => ({ status: 400, body: { error: 'Invalid request.' } });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Tuesday Night Putts' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'correction' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

  expect(await within(dialog).findByText('Check the form and try again.')).toBeInTheDocument();
  expect(within(dialog).queryByText('Invalid request.')).not.toBeInTheDocument();
});

it('prompts a reload when the league changed elsewhere', async () => {
  routes[`PATCH /api/site-admin/leagues/${LEAGUE_ID}`] = () => ({
    status: 409,
    body: { error: 'League details changed. Reload the league before saving.' },
  });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Tuesday Night Putts' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'correction' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

  expect(await within(dialog).findByText('League details changed. Reload the league before saving.')).toBeInTheDocument();
  expect(calls('GET /api/site-admin/leagues')).toHaveLength(1);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Reload' }));
  await waitFor(() => expect(calls('GET /api/site-admin/leagues')).toHaveLength(2));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('transfers ownership only after the league name is typed', async () => {
  routes[`POST /api/site-admin/leagues/${LEAGUE_ID}/owner`] = () => ({ body: tuesday });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Transfer ownership of Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText(/owner@example\.com becomes an admin and keeps access/)).toBeInTheDocument();
  expect(within(dialog).getByText(/After the transfer, the new owner's plan decides whether nights can be added\./)).toBeInTheDocument();
  const submit = within(dialog).getByRole('button', { name: 'Transfer ownership' });

  fireEvent.change(within(dialog).getByLabelText("New owner's email"), { target: { value: 'new@example.com' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'organizer_request' } });
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: 'Tuesday' } });
  expect(submit).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: 'Tuesday Putts' } });
  fireEvent.click(submit);

  await waitFor(() => expect(calls('GET /api/site-admin/leagues')).toHaveLength(2));
  expect(bodyOf(`POST /api/site-admin/leagues/${LEAGUE_ID}/owner`)).toEqual({
    email: 'new@example.com',
    reason: 'organizer_request',
    confirmName: 'Tuesday Putts',
  });
});

it.each([true, false])('says what happens to the subscription on transfer only for a subscriber: %s', async (subscribed) => {
  leagues = [{ ...tuesday, subscribed }];
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Transfer ownership of Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).queryAllByText(/The current owner's subscription stays with them\. The league stops using it\./))
    .toHaveLength(subscribed ? 1 : 0);
  expect(within(dialog).getByText(/After the transfer, the new owner's plan decides whether nights can be added\./)).toBeInTheDocument();
});

it('shows a 400 from the server, such as making yourself owner', async () => {
  routes[`POST /api/site-admin/leagues/${LEAGUE_ID}/owner`] = () => ({
    status: 400,
    body: { error: "You can't make yourself the owner." },
  });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Transfer ownership of Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText("New owner's email"), { target: { value: 'me@example.com' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'coverage' } });
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: 'Tuesday Putts' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Transfer ownership' }));
  expect(await within(dialog).findByText("You can't make yourself the owner.")).toBeInTheDocument();
  expect(within(dialog).queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
});

it('deletes a league with a reason and the typed name', async () => {
  routes[`DELETE /api/site-admin/leagues/${LEAGUE_ID}`] = () => {
    leagues = [chains];
    return { body: { deleted: true } };
  };
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Delete Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText(/removes the league and its 12 events.*You can restore it from Deleted\./)).toBeInTheDocument();
  const submit = within(dialog).getByRole('button', { name: 'Delete league' });
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: 'Tuesday Putts' } });
  expect(submit).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'cleanup' } });
  fireEvent.click(submit);

  await waitFor(() => expect(screen.queryByRole('link', { name: 'Tuesday Putts' })).not.toBeInTheDocument());
  expect(bodyOf(`DELETE /api/site-admin/leagues/${LEAGUE_ID}`)).toEqual({ reason: 'cleanup', confirmName: 'Tuesday Putts' });
});

it('adds and removes league admins, never offering to remove the owner', async () => {
  routes[`POST /api/site-admin/leagues/${LEAGUE_ID}/admins`] = () => ({ body: tuesday });
  routes[`DELETE /api/site-admin/leagues/${LEAGUE_ID}/admins/${HELPER}`] = () => ({ body: tuesday });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Manage admins of Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  const list = within(dialog).getByRole('list', { name: 'League admins' });
  expect(within(list).queryByRole('button', { name: 'Remove owner@example.com' })).not.toBeInTheDocument();

  fireEvent.change(within(dialog).getByLabelText('Add an admin by email'), { target: { value: 'helper@example.com' } });
  expect(within(dialog).getByText('That account is already on this league.')).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText('Add an admin by email'), { target: { value: 'NEW@example.com' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'coverage' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add admin' }));
  await waitFor(() => expect(calls('GET /api/site-admin/leagues')).toHaveLength(2));
  expect(bodyOf(`POST /api/site-admin/leagues/${LEAGUE_ID}/admins`)).toEqual({ email: 'NEW@example.com', reason: 'coverage' });

  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove helper@example.com' }));
  const remove = within(dialog).getByRole('button', { name: 'Remove admin' });
  expect(remove).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'security' } });
  fireEvent.click(remove);
  await waitFor(() => expect(calls('GET /api/site-admin/leagues')).toHaveLength(3));
  expect(bodyOf(`DELETE /api/site-admin/leagues/${LEAGUE_ID}/admins/${HELPER}`)).toEqual({ reason: 'security' });
  expect(within(dialog).getByRole('list', { name: 'League admins' })).toBeInTheDocument();
});

it('returns to the gate and drops the list when the server no longer accepts the session', async () => {
  routes[`DELETE /api/site-admin/leagues/${LEAGUE_ID}`] = () => ({ status: 403, body: { error: 'Forbidden' } });
  routes['GET /api/site-admin/access'] = () => ({ body: { isSiteAdmin: true, aal2: false } });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Delete Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'cleanup' } });
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: 'Tuesday Putts' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete league' }));

  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/admin/site'));
  // Navigation is mocked, so the list must be gone on its own, not because the page changed.
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'All leagues' })).not.toBeInTheDocument();
  expect(screen.queryByText('owner@example.com')).not.toBeInTheDocument();
});

it('drops the list when access is lost from the admins dialog, ignoring a late list response', async () => {
  let releaseList!: () => void;
  routes[`POST /api/site-admin/leagues/${LEAGUE_ID}/admins`] = () => ({ status: 401, body: { error: 'Unauthorized' } });
  routes['GET /api/site-admin/access'] = () => ({ body: { isSiteAdmin: false, aal2: false } });
  await renderList();
  // A refresh started before access was lost must not repopulate the page.
  routes['GET /api/site-admin/leagues'] = () => new Promise<Reply>((resolve) => (releaseList = () => resolve({ body: { leagues } })));
  fireEvent.click(screen.getByRole('button', { name: 'Edit Tuesday Putts' }));
  let dialog = await screen.findByRole('dialog');
  routes[`PATCH /api/site-admin/leagues/${LEAGUE_ID}`] = () => ({ body: tuesday });
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Renamed' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'correction' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(calls('GET /api/site-admin/leagues')).toHaveLength(2));

  fireEvent.click(screen.getByRole('button', { name: 'Manage admins of Tuesday Putts' }));
  dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Add an admin by email'), { target: { value: 'new@example.com' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'coverage' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add admin' }));

  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/admin/site'));
  expect(screen.queryByRole('list', { name: 'All leagues' })).not.toBeInTheDocument();
  await act(async () => releaseList());
  expect(screen.queryByRole('list', { name: 'All leagues' })).not.toBeInTheDocument();
  expect(screen.queryByText('helper@example.com')).not.toBeInTheDocument();
});

it('leaves for the gate when the list itself is refused', async () => {
  routes['GET /api/site-admin/leagues'] = () => ({ status: 403, body: { error: 'Forbidden' } });
  routes['GET /api/site-admin/access'] = () => ({ body: { isSiteAdmin: false, aal2: false } });
  render(<SiteLeagues />);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/admin/site'));
  expect(screen.queryByRole('list', { name: 'All leagues' })).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('shows an unknown email as a form error without offering a reload', async () => {
  routes[`POST /api/site-admin/leagues/${LEAGUE_ID}/admins`] = () => ({
    status: 404,
    body: { error: 'No eligible account found with that email.' },
  });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Manage admins of Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Add an admin by email'), { target: { value: 'nobody@example.com' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'coverage' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add admin' }));
  expect(await within(dialog).findByText('No eligible account found with that email.')).toBeInTheDocument();
  expect(within(dialog).queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
});

it('offers a reload when the league was deleted elsewhere', async () => {
  routes[`DELETE /api/site-admin/leagues/${LEAGUE_ID}`] = () => ({ status: 404, body: { error: 'League not found.' } });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Delete Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'cleanup' } });
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: 'Tuesday Putts' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete league' }));
  expect(await within(dialog).findByText('League not found.')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Reload' })).toBeInTheDocument();
});

it('reports a 403 as a permission error while access is still verified', async () => {
  routes[`DELETE /api/site-admin/leagues/${LEAGUE_ID}`] = () => ({ status: 403, body: { error: 'Forbidden' } });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Delete Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'cleanup' } });
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: 'Tuesday Putts' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete league' }));
  expect(await within(dialog).findByText("You don't have permission to make this change.")).toBeInTheDocument();
  expect(mockRouter.replace).not.toHaveBeenCalled();
});

it('keeps the opened values as the edit baseline when a refresh lands mid-edit', async () => {
  let releaseList!: () => void;
  routes[`PATCH /api/site-admin/leagues/${LEAGUE_ID}`] = () => ({ body: tuesday });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Tuesday Putts' }));
  let dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Tuesday Putts' + ' Club' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'correction' } });
  // The refresh after this save is held, then lands with someone else's city change.
  routes['GET /api/site-admin/leagues'] = () =>
    new Promise<Reply>((resolve) => (releaseList = () => resolve({ body: { leagues: [chains, { ...tuesday, city: 'Round Rock' }] } })));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: 'Edit Tuesday Putts' }));
  dialog = await screen.findByRole('dialog');
  await act(async () => releaseList());
  expect(within(dialog).getByLabelText('City (optional)')).toHaveValue('Austin');
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Tuesday Night' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'correction' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(calls(`PATCH /api/site-admin/leagues/${LEAGUE_ID}`)).toHaveLength(2));
  // Never sends the stale city as a change, and `expected` is what the editor showed, so the server can refuse.
  expect(bodyOf(`PATCH /api/site-admin/leagues/${LEAGUE_ID}`, 1)).toEqual({
    name: 'Tuesday Night',
    expected: { name: 'Tuesday Putts', city: 'Austin' },
    reason: 'correction',
  });
});

it('requires the exact league name, without trimming, and sends what was typed', async () => {
  routes[`DELETE /api/site-admin/leagues/${LEAGUE_ID}`] = () => ({ body: { deleted: true } });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Delete Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  const submit = within(dialog).getByRole('button', { name: 'Delete league' });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'cleanup' } });
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: 'Tuesday Putts ' } });
  expect(submit).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: ' Tuesday Putts' } });
  expect(submit).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: 'Tuesday Putts' } });
  fireEvent.click(submit);
  await waitFor(() => expect(calls(`DELETE /api/site-admin/leagues/${LEAGUE_ID}`)).toHaveLength(1));
  expect(bodyOf(`DELETE /api/site-admin/leagues/${LEAGUE_ID}`).confirmName).toBe('Tuesday Putts');
});

it('never accepts a blank confirmation, even for a league with a blank name', async () => {
  leagues = [{ ...tuesday, name: '' }];
  render(<SiteLeagues />);
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'cleanup' } });
  expect(within(dialog).getByLabelText('League name')).toHaveValue('');
  expect(within(dialog).getByRole('button', { name: 'Delete league' })).toBeDisabled();
});

it('keeps account emails out of success toasts', async () => {
  routes[`POST /api/site-admin/leagues/${LEAGUE_ID}/owner`] = () => ({ body: tuesday });
  routes[`POST /api/site-admin/leagues/${LEAGUE_ID}/admins`] = () => ({ body: tuesday });
  routes[`DELETE /api/site-admin/leagues/${LEAGUE_ID}/admins/${HELPER}`] = () => ({ body: tuesday });
  await renderList();

  fireEvent.click(screen.getByRole('button', { name: 'Transfer ownership of Tuesday Putts' }));
  let dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText("New owner's email"), { target: { value: 'new@example.com' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'organizer_request' } });
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: 'Tuesday Putts' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Transfer ownership' }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(1));

  fireEvent.click(screen.getByRole('button', { name: 'Manage admins of Tuesday Putts' }));
  dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Add an admin by email'), { target: { value: 'added@example.com' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'coverage' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add admin' }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(2));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove helper@example.com' }));
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'security' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove admin' }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(3));

  expect(JSON.stringify(mockToast.mock.calls)).not.toMatch(/@/);
});

it('publishes nothing when a write finishes after the page was unmounted', async () => {
  let releaseWrite!: () => void;
  routes[`POST /api/site-admin/leagues/${LEAGUE_ID}/admins`] = () =>
    new Promise<Reply>((resolve) => (releaseWrite = () => resolve({ body: tuesday })));
  render(<SiteLeagues />);
  await screen.findByRole('list', { name: 'All leagues' });
  fireEvent.click(screen.getByRole('button', { name: 'Manage admins of Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Add an admin by email'), { target: { value: 'added@example.com' } });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'coverage' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add admin' }));
  await waitFor(() => expect(calls(`POST /api/site-admin/leagues/${LEAGUE_ID}/admins`)).toHaveLength(1));

  // The session boundary unmounts the page after an account switch.
  cleanup();
  await act(async () => releaseWrite());
  expect(mockToast).not.toHaveBeenCalled();
  expect(calls('GET /api/site-admin/leagues')).toHaveLength(1);
});

it('lays the card actions out as one row of five on a phone, without coverage', async () => {
  await renderList();
  const actions = within(row('Tuesday Putts')).getByTestId('league-actions');
  expect(actions).toHaveClass('grid', 'grid-cols-5');
  expect(within(actions).getAllByRole('button')).toHaveLength(5);
  expect(screen.queryByText(/coverage|complimentary/i)).not.toBeInTheDocument();
  expect(within(actions).getByRole('button', { name: 'Delete Tuesday Putts' })).not.toHaveClass('ml-auto');
});

it('shows a legacy name with its exact spacing and says the spaces must be typed', async () => {
  leagues = [{ ...tuesday, name: ' Tuesday  Putts ' }];
  routes[`DELETE /api/site-admin/leagues/${LEAGUE_ID}`] = () => ({ body: { deleted: true } });
  render(<SiteLeagues />);
  fireEvent.click(await screen.findByRole('button', { name: /^Delete\s+Tuesday\s+Putts\s*$/ }));
  const dialog = await screen.findByRole('dialog');
  const prompt = within(dialog).getByText(/exactly to confirm/);
  const expected = prompt.querySelector('.whitespace-pre-wrap');
  expect(expected?.textContent).toBe('\u201c Tuesday  Putts \u201d');
  expect(prompt).toHaveTextContent(/includes leading, trailing and double spaces/);

  const submit = within(dialog).getByRole('button', { name: 'Delete league' });
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'cleanup' } });
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: 'Tuesday Putts' } });
  expect(submit).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: ' Tuesday  Putts ' } });
  fireEvent.click(submit);
  await waitFor(() => expect(calls(`DELETE /api/site-admin/leagues/${LEAGUE_ID}`)).toHaveLength(1));
  expect(bodyOf(`DELETE /api/site-admin/leagues/${LEAGUE_ID}`).confirmName).toBe(' Tuesday  Putts ');
});

it('adds no spacing note for an ordinary name', async () => {
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Delete Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).queryByText(/includes .* spaces/)).not.toBeInTheDocument();
});

it('keeps raw spacing out of dialog titles while the confirmation keeps it exact', async () => {
  leagues = [{ ...tuesday, name: 'Spaced  Out League ' }];
  render(<SiteLeagues />);
  fireEvent.click(await screen.findByRole('button', { name: /^Delete\s+Spaced/ }));
  let dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('heading').textContent).toBe('Delete Spaced Out League?');
  expect(within(dialog).getByText(/exactly to confirm/).querySelector('.whitespace-pre-wrap')?.textContent).toBe(
    '\u201cSpaced  Out League \u201d'
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: /^Transfer ownership of/ }));
  dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('heading').textContent).toBe('Transfer ownership of Spaced Out League?');
});

it('tells someone working down the list when a refresh after a write fails', async () => {
  routes[`DELETE /api/site-admin/leagues/${OTHER_ID}`] = () => ({ body: { deleted: true } });
  await renderList();
  routes['GET /api/site-admin/leagues'] = () => ({ status: 500, body: { error: 'Internal server error' } });
  fireEvent.click(screen.getByRole('button', { name: 'Delete Chains Club' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'cleanup' } });
  fireEvent.change(within(dialog).getByLabelText('League name'), { target: { value: 'Chains Club' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete league' }));
  expect(await screen.findByText(/Couldn't refresh: Internal server error/)).toBeInTheDocument();
  expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't refresh leagues", variant: 'destructive' }));
  expect(screen.getByRole('list', { name: 'All leagues' })).toBeInTheDocument();
});

it('explains verification and verifies a league with a reason, updating the row from the response', async () => {
  routes[`PUT /api/site-admin/leagues/${LEAGUE_ID}/verification`] = () => ({
    body: { success: true, league: { ...tuesday, historyVerified: true } },
  });
  await renderList();
  expect(
    screen.getByText("Frames from verified leagues count toward pool seeding in other leagues when putted within 1 ft of that event's distance.")
  ).toBeInTheDocument();
  expect(within(row('Tuesday Putts')).getByText('Unverified')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Verify history of Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  const submit = within(dialog).getByRole('button', { name: 'Verify history' });
  expect(submit).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'organizer_request' } });
  fireEvent.click(submit);

  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(bodyOf(`PUT /api/site-admin/leagues/${LEAGUE_ID}/verification`)).toEqual({
    historyVerified: true,
    reason: 'organizer_request',
  });
  expect(within(row('Tuesday Putts')).getByText('Verified history')).toBeInTheDocument();
  expect(within(row('Tuesday Putts')).getByRole('button', { name: 'Remove verification from Tuesday Putts' })).toBeInTheDocument();
  expect(within(row('Chains Club')).getByText('Unverified')).toBeInTheDocument();
  expect(calls('GET /api/site-admin/leagues')).toHaveLength(1);
});

it('removes verification from a verified league', async () => {
  leagues = [chains, { ...tuesday, historyVerified: true }];
  routes[`PUT /api/site-admin/leagues/${LEAGUE_ID}/verification`] = () => ({
    body: { success: true, league: { ...tuesday, historyVerified: false } },
  });
  await renderList();
  fireEvent.click(screen.getByRole('button', { name: 'Remove verification from Tuesday Putts' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'correction' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove verification' }));

  await waitFor(() => expect(within(row('Tuesday Putts')).getByText('Unverified')).toBeInTheDocument());
  expect(bodyOf(`PUT /api/site-admin/leagues/${LEAGUE_ID}/verification`)).toEqual({
    historyVerified: false,
    reason: 'correction',
  });
});
