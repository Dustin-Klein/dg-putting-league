import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SiteOwnerRow } from '@/lib/types/site-admin';
import { SiteOwners } from '../site-owners';

const mockToast = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));
const mockRouter = { replace: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));

const two: SiteOwnerRow = {
  userId: '11111111-1111-4111-8111-111111111111',
  email: 'owner@example.com',
  coverage: null,
  subscribed: false,
  nightsUsed: 1,
  leagues: [
    { id: 'league-1', name: 'Chains Club', city: 'Denver' },
    { id: 'league-2', name: 'Tuesday Putts', city: null },
  ],
};
const noEmail: SiteOwnerRow = {
  userId: '22222222-2222-4222-8222-222222222222',
  email: null,
  coverage: { through: null },
  subscribed: false,
  nightsUsed: 5,
  leagues: [{ id: 'league-3', name: 'Lakeside', city: null }],
};

type Reply = { status?: number; body: unknown };
let reply: () => Reply | Promise<Reply>;
let access: Reply;

const serve = (owners: SiteOwnerRow[], limitsOn = true) => {
  reply = () => ({ body: { limitsOn, owners } });
};

beforeEach(() => {
  jest.clearAllMocks();
  serve([two, noEmail]);
  access = { body: { isSiteAdmin: true, aal2: true } };
  global.fetch = jest.fn(async (url: string) => {
    if (url !== '/api/site-admin/owners' && url !== '/api/site-admin/access') throw new Error(`unexpected ${url}`);
    const { status = 200, body } = url === '/api/site-admin/access' ? access : await reply();
    return { ok: status < 400, status, json: async () => body };
  }) as unknown as typeof fetch;
});

async function renderList() {
  render(<SiteOwners />);
  await screen.findByRole('list', { name: 'All owners' });
}

const card = (league: string) =>
  within(screen.getByRole('link', { name: league }).closest('ol > li') as HTMLElement);
const search = (value: string) => fireEvent.change(screen.getByLabelText('Find an owner'), { target: { value } });

it('shows one row per owner with every league, the account ID, coverage and free nights', async () => {
  await renderList();
  expect(screen.getByText('2 owners')).toBeInTheDocument();
  const first = card('Tuesday Putts');
  expect(first.getByText('owner@example.com')).toBeInTheDocument();
  expect(first.getByText('Show ID')).toBeInTheDocument();
  expect(first.getByRole('link', { name: 'Chains Club' })).toHaveAttribute('href', '/admin/leagues/league-1');
  expect(first.getByRole('link', { name: 'Tuesday Putts' })).toHaveAttribute('href', '/admin/leagues/league-2');
  expect(first.getByText('No complimentary coverage')).toBeInTheDocument();
  expect(first.getByText('1 of 2 used')).toBeInTheDocument();
  expect(first.queryByText(/count too/)).not.toBeInTheDocument();

  const second = card('Lakeside');
  expect(second.getByText('Account without email')).toBeInTheDocument();
  expect(second.getByRole('button', { name: 'Copy account ID' })).toBeInTheDocument();
  expect(second.getByText('Complimentary')).toBeInTheDocument();
  expect(second.getByText('2 of 2 used')).toBeInTheDocument();
  expect(second.getByText('Nights created while covered count too.')).toBeInTheDocument();
  expect(screen.queryByText(/Limits on new nights are off/)).not.toBeInTheDocument();
});

it.each([
  ['2999-06-30', 'Complimentary through Jun 30, 2999', true],
  ['2020-06-30', 'Complimentary coverage ended Jun 30, 2020', false],
])('shows coverage through %s as "%s"', async (through, label, current) => {
  serve([{ ...two, coverage: { through }, nightsUsed: 0 }]);
  await renderList();
  const badge = screen.getByText(label);
  if (current) expect(badge).not.toHaveClass('border-input');
  else expect(badge).toHaveClass('border-input');
  expect(screen.getByText('0 of 2 used')).toBeInTheDocument();
  expect(screen.queryAllByText('Nights created while covered count too.')).toHaveLength(current ? 1 : 0);
});

it('says that nights count for a subscriber without complimentary coverage', async () => {
  serve([{ ...two, subscribed: true }]);
  await renderList();
  expect(screen.getByText('Subscribed')).toBeInTheDocument();
  expect(screen.getByText('No complimentary coverage')).toBeInTheDocument();
  expect(screen.getByText('Nights created while covered count too.')).toBeInTheDocument();
});

it('keeps the counts and explains them once when limits are off', async () => {
  serve([two, noEmail], false);
  await renderList();
  expect(
    screen.getByText("Limits on new nights are off. New nights aren't being counted, and coverage has no effect until limits are on.")
  ).toBeInTheDocument();
  expect(screen.getByText('1 of 2 used')).toBeInTheDocument();
});

it.each(['OWNER@example', 'chains', 'tuesday'])('finds an owner by "%s" and still lists all their leagues', async (query) => {
  await renderList();
  search(query);
  expect(screen.getByText('Showing 1 of 2 owners')).toBeInTheDocument();
  expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Chains Club', 'Tuesday Putts']);
});

it('clears a search that matches nothing', async () => {
  await renderList();
  search('zzz');
  expect(screen.getByText('No owners match “zzz”')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
  expect(screen.getByRole('link', { name: 'Lakeside' })).toBeInTheDocument();
});

it('says when no account owns a league', async () => {
  serve([]);
  render(<SiteOwners />);
  expect(await screen.findByText('No account owns a league yet')).toBeInTheDocument();
  expect(screen.queryByLabelText('Find an owner')).not.toBeInTheDocument();
});

it('retries after a failed first load', async () => {
  reply = () => ({ status: 500, body: { error: 'Internal server error' } });
  render(<SiteOwners />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading owners…');
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  serve([two]);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('owner@example.com')).toBeInTheDocument();
  expect(mockToast).not.toHaveBeenCalled();
});

it('keeps the list through a failed refresh and clears the warning after a good one', async () => {
  serve([two]);
  await renderList();
  reply = () => ({ status: 500, body: { error: 'Internal server error' } });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/^Couldn't refresh:/);
  expect(screen.getByText('owner@example.com')).toBeInTheDocument();
  expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't refresh owners" }));

  serve([{ ...two, nightsUsed: 2 }]);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('2 of 2 used')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('ignores a slow response that a newer load replaced', async () => {
  serve([two]);
  await renderList();
  let finish!: (value: Reply) => void;
  reply = () => new Promise((resolve) => (finish = resolve));
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  serve([{ ...two, nightsUsed: 2 }]);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('2 of 2 used')).toBeInTheDocument();
  await act(async () => finish({ body: { limitsOn: true, owners: [noEmail] } }));
  expect(screen.getByText('owner@example.com')).toBeInTheDocument();
});

it('drops the list and returns to the gate when access is gone', async () => {
  await renderList();
  reply = () => ({ status: 403, body: { error: 'Forbidden' } });
  access = { body: { isSiteAdmin: false, aal2: false } };
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/admin/site'));
  await waitFor(() => expect(screen.queryByText('owner@example.com')).not.toBeInTheDocument());
});

describe('with an owner ID', () => {
  const showAll = () => screen.queryByRole('link', { name: 'Show all owners' });

  it('shows only that owner until the ID goes', async () => {
    const { rerender } = render(<SiteOwners ownerId={noEmail.userId} />);
    expect(await screen.findByText('Showing 1 of 2 owners')).toBeInTheDocument();
    expect(card('Lakeside').getByRole('button', { name: `Change coverage for account ${noEmail.userId}` })).toBeInTheDocument();
    expect(screen.queryByText('owner@example.com')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Find an owner')).not.toBeInTheDocument();
    expect(showAll()).toHaveAttribute('href', '/admin/site/owners');

    rerender(<SiteOwners />);
    expect(screen.getByText('2 owners')).toBeInTheDocument();
    expect(screen.getByText('owner@example.com')).toBeInTheDocument();
    expect(screen.getByLabelText('Find an owner')).toHaveValue('');
    expect(showAll()).not.toBeInTheDocument();
  });

  it.each([
    ['other accounts do', [two]],
    ['no account does', []],
  ])('says the account no longer owns a league when %s', async (_label, owners) => {
    serve(owners);
    render(<SiteOwners ownerId={noEmail.userId} />);
    expect(await screen.findByText('This account no longer owns a league.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(showAll()).toBeInTheDocument();
  });
});
