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
  emailMatch: 'none_on_file',
  claimedAt: '2026-12-17T18:30:00.000Z',
  player: { id: 'p184', player_number: 184, full_name: 'Sam Reed', nickname: 'Chains' },
};
const other: SitePlayerClaim = {
  ...sam,
  id: '22222222-2222-4222-8222-222222222222',
  userId: 'bbbbbbbb-2222-4222-8222-222222222222',
  email: 'other@example.com',
  player: { id: 'p9', player_number: 9, full_name: 'Alex Park', nickname: null },
};

const REMOVE_SAM = 'Remove link between sam@example.com and #184 Sam Reed';
const CLAIMS = '/api/site-admin/player-claims';

type Reply = { status?: number; body: unknown };
let list: Reply;
let access: Reply;
let write: () => Reply;
let fetchMock: jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  list = { body: { claims: [sam], reports: [] } };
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

async function rows() {
  return within(await screen.findByRole('list', { name: 'Linked players' })).getAllByRole('listitem');
}

async function removeLink(button: string, reason: string) {
  const opener = await screen.findByRole('button', { name: button });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('button', { name: 'Remove link' })).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: reason } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove link' }));
  return dialog;
}

it('lists each linked player with the account and when it was linked', async () => {
  list = { body: { claims: [sam, other], reports: [] } };
  render(<SiteClaims />);
  const [row, second] = await rows();
  expect(within(row).getByRole('link', { name: '#184 Sam Reed' })).toHaveAttribute('href', '/player/184');
  expect(within(row).getByText('Nickname: Chains')).toBeInTheDocument();
  expect(within(row).getByText('sam@example.com')).toBeInTheDocument();
  expect(row.querySelector('time')).toHaveAttribute('datetime', sam.claimedAt);
  expect(within(row).queryByText('Account unavailable')).not.toBeInTheDocument();
  expect(within(second).getByText('other@example.com')).toBeInTheDocument();
  expect(screen.getByText('2 players')).toBeInTheDocument();
  expect(screen.getByText('No open reports')).toBeInTheDocument();
});

it('says when no player is linked', async () => {
  list = { body: { claims: [], reports: [] } };
  render(<SiteClaims />);
  expect(await screen.findByText('No players are linked to an account yet')).toBeInTheDocument();
});

it('removes one link, updates the list and keeps keyboard focus', async () => {
  list = { body: { claims: [sam, other], reports: [] } };
  render(<SiteClaims />);
  await rows();
  list = { body: { claims: [other], reports: [] } };
  await removeLink(REMOVE_SAM, 'wrong_player');
  await waitFor(() => expect(screen.queryByText('sam@example.com')).not.toBeInTheDocument());
  expect(await rows()).toHaveLength(1);
  expect(writes()).toEqual([['DELETE', `${CLAIMS}/${sam.id}`, { reason: 'wrong_player' }]]);
  expect(mockToast).toHaveBeenCalledWith({ title: 'Link removed', description: '#184 Sam Reed' });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Linked players' })).toHaveFocus());
});

it('removes the link of an unavailable account', async () => {
  list = { body: { claims: [{ ...sam, accountAvailable: false, email: null }], reports: [] } };
  render(<SiteClaims />);
  const [row] = await rows();
  expect(within(row).getByText('Account unavailable')).toBeInTheDocument();
  expect(within(row).getByText(sam.userId.slice(0, 8), { exact: false })).toBeInTheDocument();
  list = { body: { claims: [], reports: [] } };
  const dialog = await removeLink(`Remove link between No email (${sam.userId}) and #184 Sam Reed`, 'account_unavailable');
  expect(
    within(dialog).getAllByRole('option').map((option) => option.getAttribute('value')).filter(Boolean)
  ).toEqual(['wrong_player', 'player_request', 'account_unavailable', 'security']);
  expect(await screen.findByText('No players are linked to an account yet')).toBeInTheDocument();
  expect(writes()).toEqual([['DELETE', `${CLAIMS}/${sam.id}`, { reason: 'account_unavailable' }]]);
});

it('explains a link removed elsewhere and reloads the list behind the dialog', async () => {
  render(<SiteClaims />);
  await rows();
  list = { body: { claims: [], reports: [] } };
  write = () => ({ status: 409, body: { error: 'The link has changed.' } });
  const dialog = await removeLink(REMOVE_SAM, 'player_request');
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('The link has changed.');
  expect(await screen.findByText('No players are linked to an account yet')).toBeInTheDocument();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Linked players' })).toHaveFocus());
  expect(mockToast).not.toHaveBeenCalled();
});

it('recovers from a failed first load', async () => {
  const good = list;
  list = { status: 500, body: { error: 'Internal server error' } };
  render(<SiteClaims />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Internal server error');
  list = good;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await rows()).toHaveLength(1);
});

it('keeps the list when a refresh fails', async () => {
  render(<SiteClaims />);
  await rows();
  list = { status: 500, body: { error: 'Internal server error' } };
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't refresh: Internal server error");
  expect(await rows()).toHaveLength(1);
});

it('drops the list and returns to the gate when access is lost during a removal', async () => {
  render(<SiteClaims />);
  await rows();
  write = () => ({ status: 403, body: { error: 'Forbidden' } });
  access = { body: { isSiteAdmin: true, aal2: false } };
  await removeLink(REMOVE_SAM, 'security');
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/admin/site'));
  await waitFor(() => expect(screen.queryByText('sam@example.com')).not.toBeInTheDocument());
});
