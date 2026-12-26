import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SiteAdminDashboard, SiteAdminPlayer } from '@/lib/types/site-admin';
import { SiteAdminConsole } from '../site-admin-console';

jest.mock('../mfa-gate', () => ({
  MfaGate: ({ onVerified, requireCode }: { onVerified: () => void; requireCode?: boolean }) => (
    <button type="button" onClick={onVerified}>
      {requireCode ? 'Mock code required' : 'Mock verify'}
    </button>
  ),
}));
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));
// One object for every render, like the real router, so effects depending on it don't resubscribe.
const mockRouter = { replace: jest.fn(), push: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
let mockAuthListener: ((event: string, session: unknown) => void) | null = null;
// What the browser's session storage holds now, which can change before any auth event is delivered.
let mockStoredSession: unknown = null;
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (listener: (event: string, session: unknown) => void) => {
        mockAuthListener = listener;
        return { data: { subscription: { unsubscribe: jest.fn() } } };
      },
      getSession: async () => ({ data: { session: mockStoredSession }, error: null }),
    },
  }),
}));

function mockSession(userId: string, sessionId: string) {
  const payload = btoa(JSON.stringify({ sub: userId, session_id: sessionId }));
  return { access_token: `e30.${payload}.sig`, user: { id: userId } };
}

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const NEW = '33333333-3333-4333-8333-333333333333';
const PLAYER_ID = '44444444-4444-4444-8444-444444444444';

const dashboard: SiteAdminDashboard = {
  userId: ME,
  admins: [
    { userId: ME, grantedAt: '2026-12-01T10:00:00Z' },
    { userId: OTHER, grantedAt: '2026-12-02T10:00:00Z' },
  ],
  openPlayerReports: 0,
  audit: [
    {
      id: '7',
      createdAt: '2026-12-03T10:00:00Z',
      actorId: ME,
      targetId: PLAYER_ID,
      action: 'correct_player',
      reason: 'typo',
      changedFields: ['full_name', 'nickname'],
      subjectId: null,
      targetLabel: null,
      subjectEmail: null,
      actorEmail: null,
    },
  ],
};

const player: SiteAdminPlayer = { id: PLAYER_ID, player_number: 42, full_name: 'Jon Smith', nickname: null };

type Handler = (init?: RequestInit) => { status?: number; body: unknown };
let routes: Record<string, Handler>;
let fetchMock: jest.Mock;

function respond({ status = 200, body }: { status?: number; body: unknown }) {
  return Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAuthListener = null;
  mockStoredSession = mockSession(ME, 'session-1');
  routes = {
    'GET /api/site-admin': () => ({ body: dashboard }),
    'GET /api/site-admin/access': () => ({ body: { isSiteAdmin: true, aal2: true } }),
  };
  fetchMock = jest.fn((url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
    const handler = routes[key];
    if (!handler) return Promise.reject(new Error(`unexpected ${key}`));
    return respond(handler(init));
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

async function openDashboard() {
  render(<SiteAdminConsole view="access" />);
  fireEvent.click(screen.getByRole('button', { name: 'Mock verify' }));
  return screen.findByRole('list', { name: 'Site admin accounts' });
}

function calls(key: string) {
  return fetchMock.mock.calls.filter(([url, init]) => `${init?.method ?? 'GET'} ${url.split('?')[0]}` === key);
}

it('loads no data before MFA verification', () => {
  render(<SiteAdminConsole view="access" />);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(screen.queryByText('Site admins')).not.toBeInTheDocument();
});

it('shows admins on Access & players, and never offers self-removal', async () => {
  const list = await openDashboard();
  const items = within(list).getAllByRole('listitem');
  expect(within(items[0]).getByText('You')).toBeInTheDocument();
  expect(within(items[0]).queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
  expect(within(items[1]).getByRole('button', { name: /Remove/ })).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Site admin changes' })).not.toBeInTheDocument();
});

it('shows recent activity and shortcuts on the overview', async () => {
  render(<SiteAdminConsole view="overview" />);
  fireEvent.click(screen.getByRole('button', { name: 'Mock verify' }));
  const activity = await screen.findByRole('list', { name: 'Site admin changes' });
  expect(within(activity).getByText('Player corrected')).toBeInTheDocument();
  expect(within(activity).getByText(/Full name, Nickname/)).toBeInTheDocument();
  expect(within(activity).getByText(PLAYER_ID)).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Site admin accounts' })).not.toBeInTheDocument();
  const shortcuts = screen.getByRole('list', { name: 'Site admin areas' });
  expect(within(shortcuts).getByRole('link', { name: /Leagues/ })).toHaveAttribute('href', '/admin/site/leagues');
  expect(within(shortcuts).getByRole('link', { name: /^Owners/ })).toHaveAttribute('href', '/admin/site/owners');
  expect(within(shortcuts).getByText('Coverage and free nights for every account that owns a league.')).toBeInTheDocument();
  expect(within(shortcuts).getByRole('link', { name: /Events/ })).toHaveAttribute('href', '/admin/site/events');
  expect(within(shortcuts).getByText('Every event on the site. View, fix a date or location, or delete.')).toBeInTheDocument();
  expect(within(shortcuts).getByRole('link', { name: /^Deleted/ })).toHaveAttribute('href', '/admin/site/deleted');
});

it.each([
  [0, 'Player claims'],
  [1, 'Player claims1 open report'],
  [2, 'Player claims2 open reports'],
])('shows %i open reports on the overview shortcut', async (openPlayerReports, title) => {
  routes['GET /api/site-admin'] = () => ({ body: { ...dashboard, openPlayerReports } });
  render(<SiteAdminConsole view="overview" />);
  fireEvent.click(screen.getByRole('button', { name: 'Mock verify' }));
  const shortcuts = await screen.findByRole('list', { name: 'Site admin areas' });
  const link = within(shortcuts).getByRole('link', { name: /^Player claims/ });
  expect(link).toHaveAttribute('href', '/admin/site/claims');
  expect(link).toHaveTextContent(`${title}Review reports`);
});

it('shows the site admin navigation only after verification, replacing the all-leagues link', async () => {
  render(<SiteAdminConsole view="access" />);
  expect(screen.queryByRole('navigation', { name: 'Site admin' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Mock verify' }));
  await screen.findByRole('list', { name: 'Site admin accounts' });
  const nav = screen.getByRole('navigation', { name: 'Site admin' });
  const links = within(nav).getAllByRole('link');
  expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
    ['Overview', '/admin/site'],
    ['Leagues', '/admin/site/leagues'],
    ['Owners', '/admin/site/owners'],
    ['Events', '/admin/site/events'],
    ['Player claims', '/admin/site/claims'],
    ['Deleted', '/admin/site/deleted'],
    ['Access & players', '/admin/site?view=access'],
  ]);
  expect(within(nav).getByRole('link', { name: 'Access & players' })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByRole('link', { name: /Manage all leagues/ })).not.toBeInTheDocument();
});

it('explains global league access when granting and what revocation keeps', async () => {
  await openDashboard();
  fireEvent.change(screen.getByLabelText('Add by account ID'), { target: { value: NEW } });
  fireEvent.click(screen.getByRole('button', { name: /Grant access/ }));
  const grant = await screen.findByRole('dialog');
  expect(within(grant).getByText(/manage every league and event, including adding league admins and deleting leagues/)).toBeInTheDocument();
  fireEvent.click(within(grant).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: /Remove/ }));
  const revoke = await screen.findByRole('dialog');
  expect(within(revoke).getByText(/access to every league and event it doesn't own or admin directly\. Its own league memberships are kept\./)).toBeInTheDocument();
});

it('grants access by UUID only after choosing a reason and confirming, then refetches', async () => {
  routes['POST /api/site-admin'] = () => ({ body: { success: true } });
  await openDashboard();

  const input = screen.getByLabelText('Add by account ID');
  fireEvent.change(input, { target: { value: 'not-a-uuid' } });
  fireEvent.click(screen.getByRole('button', { name: /Grant access/ }));
  expect(await screen.findByText('Enter the full 36-character account UUID.')).toBeInTheDocument();

  fireEvent.change(input, { target: { value: NEW.toUpperCase() } });
  fireEvent.click(screen.getByRole('button', { name: /Grant access/ }));
  const dialog = await screen.findByRole('dialog');
  const confirm = within(dialog).getByRole('button', { name: 'Grant access' });
  expect(confirm).toBeDisabled();

  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'onboarding' } });
  fireEvent.click(confirm);
  fireEvent.click(confirm);

  await waitFor(() => expect(calls('GET /api/site-admin')).toHaveLength(2));
  const posts = calls('POST /api/site-admin');
  expect(posts).toHaveLength(1);
  expect(JSON.parse(posts[0][1].body)).toEqual({ action: 'grant', userId: NEW, reason: 'onboarding' });
});

it('closes the dashboard when the role is lost', async () => {
  await openDashboard();
  routes['GET /api/site-admin'] = () => ({ status: 403, body: { error: 'Forbidden' } });
  routes['GET /api/site-admin/access'] = () => ({ body: { isSiteAdmin: false, aal2: false } });
  routes['POST /api/site-admin'] = () => ({ status: 403, body: { error: 'Forbidden' } });

  fireEvent.click(screen.getAllByRole('button', { name: /Remove/ })[0]);
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'offboarding' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove access' }));

  expect(await screen.findByText("You don't have site admin access")).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Site admin accounts' })).not.toBeInTheDocument();
});

it('returns to a required code, without reloading, when the server rejects a stale AAL2 session', async () => {
  routes['GET /api/site-admin'] = () => ({ status: 403, body: { error: 'Forbidden' } });
  routes['GET /api/site-admin/access'] = () => ({ body: { isSiteAdmin: true, aal2: false } });
  render(<SiteAdminConsole view="access" />);
  fireEvent.click(screen.getByRole('button', { name: 'Mock verify' }));

  expect(await screen.findByRole('button', { name: 'Mock code required' })).toBeInTheDocument();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(calls('GET /api/site-admin')).toHaveLength(1);
  expect(calls('GET /api/site-admin/access')).toHaveLength(1);
});

it('lists player correction before site admins so both stay reachable on mobile', async () => {
  await openDashboard();
  const admins = screen.getByRole('heading', { name: 'Site admins' });
  const player = screen.getByLabelText('Find a player');
  expect(player.compareDocumentPosition(admins) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('goes to sign-in through the router when the session ends', async () => {
  await openDashboard();
  act(() => mockAuthListener?.('SIGNED_OUT', null));
  expect(mockRouter.replace).toHaveBeenCalledWith('/auth/login');
  expect(screen.queryByRole('list', { name: 'Site admin accounts' })).not.toBeInTheDocument();
});

function holdDashboard() {
  let release!: () => void;
  fetchMock.mockImplementationOnce(
    () => new Promise((resolve) => (release = () => resolve(respond({ body: dashboard }))))
  );
  return () => act(async () => release());
}

it('drops a delayed dashboard when another account signed in before its auth event arrives', async () => {
  const release = holdDashboard();
  render(<SiteAdminConsole view="access" />);
  act(() => mockAuthListener?.('INITIAL_SESSION', mockSession(ME, 'session-1')));
  fireEvent.click(screen.getByRole('button', { name: 'Mock verify' }));
  await waitFor(() => expect(calls('GET /api/site-admin')).toHaveLength(1));

  mockStoredSession = mockSession(OTHER, 'session-2');
  await release();

  expect(await screen.findByRole('button', { name: 'Mock verify' })).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Site admin accounts' })).not.toBeInTheDocument();
  expect(screen.queryByText(PLAYER_ID)).not.toBeInTheDocument();
});

it('discards a pending dashboard when a fresh sign-in replaces the session', async () => {
  const release = holdDashboard();
  render(<SiteAdminConsole view="access" />);
  act(() => mockAuthListener?.('INITIAL_SESSION', mockSession(ME, 'session-1')));
  fireEvent.click(screen.getByRole('button', { name: 'Mock verify' }));
  await waitFor(() => expect(calls('GET /api/site-admin')).toHaveLength(1));

  mockStoredSession = mockSession(ME, 'session-2');
  act(() => mockAuthListener?.('SIGNED_IN', mockStoredSession));
  await release();

  expect(screen.getByRole('button', { name: 'Mock verify' })).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Site admin accounts' })).not.toBeInTheDocument();
});

it('keeps the dashboard on token refresh and MFA verification of the same session', async () => {
  render(<SiteAdminConsole view="access" />);
  act(() => mockAuthListener?.('INITIAL_SESSION', mockSession(ME, 'session-1')));
  fireEvent.click(screen.getByRole('button', { name: 'Mock verify' }));
  await screen.findByRole('list', { name: 'Site admin accounts' });
  act(() => mockAuthListener?.('TOKEN_REFRESHED', mockSession(ME, 'session-1')));
  act(() => mockAuthListener?.('MFA_CHALLENGE_VERIFIED', mockSession(ME, 'session-1')));
  act(() => mockAuthListener?.('SIGNED_IN', mockSession(ME, 'session-1')));
  expect(screen.getByRole('list', { name: 'Site admin accounts' })).toBeInTheDocument();
  expect(mockRouter.replace).not.toHaveBeenCalled();
});

it('corrects a player with the loaded record as the expected value', async () => {
  routes['GET /api/players/search'] = () => ({ body: { results: [{ id: PLAYER_ID, full_name: 'Jon Smith', player_number: 42 }] } });
  routes['GET /api/site-admin/players'] = () => ({ body: player });
  routes['PATCH /api/site-admin/players'] = () => ({ body: { ...player, full_name: 'John Smith', nickname: 'Smitty' } });
  await openDashboard();

  fireEvent.change(screen.getByLabelText('Find a player'), { target: { value: 'smith' } });
  fireEvent.click(await screen.findByRole('button', { name: /Jon Smith/ }, { timeout: 2000 }));

  const fullName = await screen.findByLabelText('Full name');
  const save = screen.getByRole('button', { name: 'Save correction' });
  expect(save).toBeDisabled();

  fireEvent.change(fullName, { target: { value: ' John Smith ' } });
  fireEvent.change(screen.getByLabelText('Nickname (optional)'), { target: { value: 'Smitty' } });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'typo' } });
  expect(screen.getByText(/This changes the player's name across leagues\./)).toBeInTheDocument();
  fireEvent.click(save);

  await waitFor(() => expect(calls('PATCH /api/site-admin/players')).toHaveLength(1));
  expect(JSON.parse(calls('PATCH /api/site-admin/players')[0][1].body)).toEqual({
    playerId: PLAYER_ID,
    expected: { full_name: 'Jon Smith', nickname: null },
    full_name: 'John Smith',
    nickname: 'Smitty',
    reason: 'typo',
  });
  await waitFor(() => expect(calls('GET /api/site-admin')).toHaveLength(2));
  // The search route still returns the old name; the saved record must replace it.
  const results = screen.getByRole('list', { name: 'Matching players' });
  expect(within(results).getByText('John Smith')).toBeInTheDocument();
  expect(within(results).queryByText('Jon Smith')).not.toBeInTheDocument();
});

it('locks the correction fields while the save is pending', async () => {
  routes['GET /api/players/search'] = () => ({ body: { results: [{ id: PLAYER_ID, full_name: 'Jon Smith', player_number: 42 }] } });
  routes['GET /api/site-admin/players'] = () => ({ body: player });
  let release!: () => void;
  routes['PATCH /api/site-admin/players'] = () => ({ body: { ...player, full_name: 'John Smith' } });
  const route = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url: string, init?: RequestInit) =>
    init?.method === 'PATCH' ? new Promise((resolve) => (release = () => resolve(route(url, init)))) : route(url, init)
  );
  await openDashboard();

  fireEvent.change(screen.getByLabelText('Find a player'), { target: { value: 'smith' } });
  fireEvent.click(await screen.findByRole('button', { name: /Jon Smith/ }, { timeout: 2000 }));
  fireEvent.change(await screen.findByLabelText('Full name'), { target: { value: 'John Smith' } });
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'typo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));

  const fields = () => ['Full name', 'Nickname (optional)', 'Reason'].map((label) => screen.getByLabelText(label));
  await waitFor(() => expect(calls('PATCH /api/site-admin/players')).toHaveLength(1));
  fields().forEach((field) => expect(field).toBeDisabled());

  await act(async () => release());
  await waitFor(() => fields().forEach((field) => expect(field).toBeEnabled()));
});

it('rejects names with @ before sending', async () => {
  routes['GET /api/players/search'] = () => ({ body: { results: [{ id: PLAYER_ID, full_name: 'Jon Smith', player_number: 42 }] } });
  routes['GET /api/site-admin/players'] = () => ({ body: player });
  await openDashboard();

  fireEvent.change(screen.getByLabelText('Find a player'), { target: { value: '42' } });
  fireEvent.click(await screen.findByRole('button', { name: /Jon Smith/ }, { timeout: 2000 }));
  fireEvent.change(await screen.findByLabelText('Full name'), { target: { value: 'jon@example.com' } });
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'typo' } });
  expect(screen.getByText("Full name can't contain @ or control characters.")).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save correction' })).toBeDisabled();
});
