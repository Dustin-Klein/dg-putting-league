import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SitePlayerClaim } from '@/lib/types/player-claim';
import { SiteClaims } from '../site-claims';

const mockRouter = { replace: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
const mockToast = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));

const sam: SitePlayerClaim = {
  id: '11111111-1111-4111-8111-111111111111',
  userId: 'aaaaaaaa-1111-4111-8111-111111111111',
  email: 'sam@example.com',
  accountAvailable: true,
  status: 'pending',
  requestedAt: '2026-12-16T18:30:00.000Z',
  decidedAt: null,
  player: { id: 'p184', player_number: 184, full_name: 'Sam Reed', nickname: 'Chains' },
  leagues: [{ leagueId: 'l1', name: 'Tuesday Putts', nights: 12, lastNight: '2026-12-15' }],
};
const rival: SitePlayerClaim = {
  ...sam,
  id: '22222222-2222-4222-8222-222222222222',
  userId: 'bbbbbbbb-2222-4222-8222-222222222222',
  email: 'other@example.com',
};
const linked: SitePlayerClaim = { ...rival, status: 'approved', decidedAt: '2026-12-17T18:30:00.000Z' };

const APPROVE_SAM = 'Approve sam@example.com and #184 Sam Reed';
const CLAIMS = '/api/site-admin/player-claims';

type Reply = { status?: number; body: unknown };
let list: Reply;
let access: Reply;
let write: () => Reply;
let fetchMock: jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  list = { body: { claims: [sam] } };
  access = { body: { isSiteAdmin: true, aal2: true } };
  write = () => ({ body: { success: true } });
  fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
    const { status = 200, body } =
      url === '/api/site-admin/access' ? access : (init?.method ?? 'GET') === 'GET' ? list : write();
    return { ok: status < 400, status, json: async () => body };
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

const writes = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method)
    .map(([url, init]) => [init.method, url, JSON.parse(init.body)]);

async function rows(name: 'Waiting for a decision' | 'Linked players') {
  return within(await screen.findByRole('list', { name })).getAllByRole('listitem');
}

async function decide(button: string, reason: string, submit: string) {
  const opener = await screen.findByRole('button', { name: button });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('button', { name: submit })).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: reason } });
  fireEvent.click(within(dialog).getByRole('button', { name: submit }));
  return dialog;
}

const reasonsIn = (dialog: HTMLElement) =>
  within(dialog).getAllByRole('option').map((option) => option.getAttribute('value')).filter(Boolean);

it('shows the evidence for a request and links to the profile', async () => {
  render(<SiteClaims />);
  const [row] = await rows('Waiting for a decision');
  expect(within(row).getByRole('link', { name: '#184 Sam Reed' })).toHaveAttribute('href', '/player/184');
  expect(within(row).getByText('Nickname: Chains')).toBeInTheDocument();
  expect(within(row).getByText('sam@example.com')).toBeInTheDocument();
  expect(row.querySelector('time')).toHaveAttribute('datetime', sam.requestedAt);
  expect(row).toHaveTextContent('Tuesday Putts · 12 nights, last Dec 15, 2026');
  expect(within(row).queryByText('Several requests')).not.toBeInTheDocument();
  expect(screen.getByText('No players are linked to an account yet')).toBeInTheDocument();
});

it('says when a player has no nights and when no request is waiting', async () => {
  list = { body: { claims: [{ ...linked, leagues: [] }] } };
  render(<SiteClaims />);
  const [row] = await rows('Linked players');
  expect(within(row).getByText('No nights played')).toBeInTheDocument();
  expect(row.querySelector('time')).toHaveAttribute('datetime', linked.decidedAt);
  expect(screen.getByText('No requests are waiting')).toBeInTheDocument();
});

it('flags several requests for one player, but not for different players', async () => {
  const elsewhere = { ...rival, id: 'c3', email: 'third@example.com', player: { ...sam.player, id: 'p9', player_number: 9 } };
  list = { body: { claims: [sam, rival, elsewhere] } };
  render(<SiteClaims />);
  const [first, second, third] = await rows('Waiting for a decision');
  expect(first).toHaveTextContent('Also requested by other@example.com.');
  expect(second).toHaveTextContent('Also requested by sam@example.com.');
  expect(within(third).queryByText('Several requests')).not.toBeInTheDocument();
});

it('flags an existing link on both the request and the linked player', async () => {
  list = { body: { claims: [sam, linked] } };
  render(<SiteClaims />);
  const [request] = await rows('Waiting for a decision');
  expect(within(request).getByText('Already linked')).toBeInTheDocument();
  expect(request).toHaveTextContent('Linked to other@example.com. Remove that link before approving this request.');
  const [link] = await rows('Linked players');
  expect(within(link).getByText('1 new request')).toBeInTheDocument();
});

it('approves with a claim reason after warning that the email is not proof', async () => {
  render(<SiteClaims />);
  fireEvent.click(await screen.findByRole('button', { name: APPROVE_SAM }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('The email is not proof of who this is.')).toBeInTheDocument();
  expect(within(dialog).getByText(/whether they made this request from this account/)).toBeInTheDocument();
  expect(reasonsIn(dialog)).toEqual(['confirmed_in_person', 'confirmed_by_contact']);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

  list = { body: { claims: [{ ...sam, status: 'approved', decidedAt: '2026-12-18T10:00:00.000Z' }] } };
  await decide(APPROVE_SAM, 'confirmed_in_person', 'Approve');
  expect(await rows('Linked players')).toHaveLength(1);
  expect(screen.getByText('No requests are waiting')).toBeInTheDocument();
  expect(writes()).toEqual([['POST', `${CLAIMS}/${sam.id}`, { decision: 'approve', reason: 'confirmed_in_person' }]]);
  expect(mockToast).toHaveBeenCalledWith({ title: 'Player linked', description: '#184 Sam Reed' });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Waiting for a decision' })).toHaveFocus());
});

it('rejects with a claim reason', async () => {
  render(<SiteClaims />);
  await screen.findByRole('button', { name: APPROVE_SAM });
  list = { body: { claims: [] } };
  const dialog = await decide('Reject sam@example.com and #184 Sam Reed', 'not_confirmed', 'Reject');
  expect(reasonsIn(dialog)).toEqual(['not_confirmed', 'wrong_player', 'already_linked']);
  expect(await screen.findByText('No requests are waiting')).toBeInTheDocument();
  expect(writes()).toEqual([['POST', `${CLAIMS}/${sam.id}`, { decision: 'reject', reason: 'not_confirmed' }]]);
});

it('cannot approve an unavailable account, but can reject it', async () => {
  list = { body: { claims: [{ ...sam, accountAvailable: false }] } };
  render(<SiteClaims />);
  const [row] = await rows('Waiting for a decision');
  expect(within(row).getByText('Account unavailable')).toBeInTheDocument();
  expect(within(row).getByRole('button', { name: /^Approve/ })).toBeDisabled();
  expect(within(row).getByRole('button', { name: /^Reject/ })).toBeEnabled();
});

it('removes the link of an unavailable account', async () => {
  list = { body: { claims: [{ ...linked, accountAvailable: false, email: null }] } };
  render(<SiteClaims />);
  const [row] = await rows('Linked players');
  expect(within(row).getByText('Account unavailable')).toBeInTheDocument();
  expect(within(row).getByText(linked.userId.slice(0, 8), { exact: false })).toBeInTheDocument();
  list = { body: { claims: [] } };
  const dialog = await decide(
    'Remove link between Account without email and #184 Sam Reed', 'account_unavailable', 'Remove link'
  );
  expect(reasonsIn(dialog)).toEqual(['wrong_player', 'player_request', 'account_unavailable', 'security']);
  expect(await screen.findByText('No players are linked to an account yet')).toBeInTheDocument();
  expect(writes()).toEqual([['DELETE', `${CLAIMS}/${linked.id}`, { reason: 'account_unavailable' }]]);
});

it('explains a claim cancelled elsewhere and reloads the list behind the dialog', async () => {
  render(<SiteClaims />);
  await screen.findByRole('button', { name: APPROVE_SAM });
  list = { body: { claims: [] } };
  write = () => ({ status: 409, body: { error: 'The request changed or the account is unavailable.' } });
  const dialog = await decide(APPROVE_SAM, 'confirmed_by_contact', 'Approve');
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('The request changed or the account is unavailable.');
  expect(await screen.findByText('No requests are waiting')).toBeInTheDocument();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Waiting for a decision' })).toHaveFocus());
  expect(mockToast).not.toHaveBeenCalled();
});

it('shows the conflict and the new link when the player was linked meanwhile', async () => {
  render(<SiteClaims />);
  await screen.findByRole('button', { name: APPROVE_SAM });
  list = { body: { claims: [sam, linked] } };
  const message = 'This player is already linked to another account. Remove that link first.';
  write = () => ({ status: 409, body: { error: message } });
  const dialog = await decide(APPROVE_SAM, 'confirmed_in_person', 'Approve');
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
  expect(await screen.findByText('Already linked')).toBeInTheDocument();
});

it('recovers from a failed first load', async () => {
  const good = list;
  list = { status: 500, body: { error: 'Internal server error' } };
  render(<SiteClaims />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Internal server error');
  list = good;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await rows('Waiting for a decision')).toHaveLength(1);
});

it('keeps the list when a refresh fails', async () => {
  render(<SiteClaims />);
  await rows('Waiting for a decision');
  list = { status: 500, body: { error: 'Internal server error' } };
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't refresh: Internal server error");
  expect(await rows('Waiting for a decision')).toHaveLength(1);
});

it('drops the list and returns to the gate when access is lost during a decision', async () => {
  render(<SiteClaims />);
  await rows('Waiting for a decision');
  write = () => ({ status: 403, body: { error: 'Forbidden' } });
  access = { body: { isSiteAdmin: true, aal2: false } };
  await decide(APPROVE_SAM, 'confirmed_in_person', 'Approve');
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/admin/site'));
  await waitFor(() => expect(screen.queryByText('sam@example.com')).not.toBeInTheDocument());
});
