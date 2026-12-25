import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DeletedItem } from '@/lib/types/site-admin';
import { SiteDeleted } from '../site-deleted';

const mockRouter = { replace: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));

const event: DeletedItem = {
  id: 3,
  kind: 'event',
  targetId: '11111111-1111-4111-8111-111111111111',
  label: 'Tuesday Putts · 2026-12-15',
  deletedAt: '2026-12-16T18:30:00.000Z',
  deletedBy: 'owner@example.com',
  restored: false,
};
const twin: DeletedItem = { ...event, id: 2, targetId: '22222222-2222-4222-8222-222222222222', deletedBy: null };
const league: DeletedItem = {
  ...event, id: 1, kind: 'league', targetId: '33333333-3333-4333-8333-333333333333', label: 'Chains Club', restored: true,
};

type Reply = { status?: number; body: unknown };
let list: Reply;
let access: Reply;

beforeEach(() => {
  jest.clearAllMocks();
  list = { body: { items: [event, twin, league] } };
  access = { body: { isSiteAdmin: true, aal2: true } };
  global.fetch = jest.fn(async (url: string) => {
    const { status = 200, body } = url === '/api/site-admin/access' ? access : list;
    return { ok: status < 400, status, json: async () => body };
  }) as unknown as typeof fetch;
});

async function rows() {
  render(<SiteDeleted />);
  return within(await screen.findByRole('list', { name: 'Deleted items' })).getAllByRole('listitem');
}

it('shows what was deleted, when and by whom', async () => {
  const [first, second, third] = await rows();
  expect(screen.getByText('3 items')).toBeInTheDocument();
  expect(within(first).getByText('Event')).toBeInTheDocument();
  expect(within(first).getByText('owner@example.com')).toBeInTheDocument();
  expect(first.querySelector('time')).toHaveAttribute('datetime', event.deletedAt);
  expect(within(second).getByText('Unknown account')).toBeInTheDocument();
  expect(within(third).getByText('League')).toBeInTheDocument();
});

it('tells two items with the same label apart by ID', async () => {
  const [first, second] = await rows();
  for (const [row, item] of [[first, event], [second, twin]] as const) {
    expect(row).toHaveTextContent(item.label);
    const details = row.querySelector('details')!;
    expect(details).not.toHaveAttribute('open');
    fireEvent.click(within(row).getByText('Show ID'));
    expect(details).toHaveAttribute('open');
    expect(details.querySelector('code')).toHaveTextContent(item.targetId);
  }
});

it('marks restored items, which have a link instead of Restore', async () => {
  list = { body: { items: [event, { ...twin, restored: true }, league] } };
  const [deleted, restoredEvent, restoredLeague] = await rows();
  expect(within(deleted).queryByText('Restored')).not.toBeInTheDocument();
  expect(within(deleted).queryByRole('link')).not.toBeInTheDocument();
  expect(within(deleted).getByRole('button', { name: `Restore ${event.label}` })).toBeInTheDocument();
  expect(within(restoredEvent).queryByRole('button', { name: /^Restore/ })).not.toBeInTheDocument();
  expect(within(restoredEvent).getByRole('link', { name: `View event ${twin.label}` })).toHaveAttribute('href', `/admin/event/${twin.targetId}`);
  expect(within(restoredLeague).getByText('Restored')).toBeInTheDocument();
  expect(within(restoredLeague).getByRole('link', { name: 'Manage league Chains Club' }))
    .toHaveAttribute('href', `/admin/leagues/${league.targetId}`);
});

it('says when nothing has been deleted', async () => {
  list = { body: { items: [] } };
  render(<SiteDeleted />);
  expect(screen.getByText('Loading deleted items…')).toBeInTheDocument();
  expect(await screen.findByText('Nothing has been deleted')).toBeInTheDocument();
});

it('recovers from a failed first load', async () => {
  const good = list;
  list = { status: 500, body: { error: 'Internal server error' } };
  render(<SiteDeleted />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Internal server error');
  list = good;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('list', { name: 'Deleted items' })).toBeInTheDocument();
});

it('keeps the list when a refresh fails and clears the warning once it works', async () => {
  await rows();
  const good = list;
  list = { status: 500, body: { error: 'Internal server error' } };
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't refresh: Internal server error");
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  list = good;
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});

it('drops the list and returns to the gate when access is lost', async () => {
  await rows();
  list = { status: 403, body: { error: 'Forbidden' } };
  access = { body: { isSiteAdmin: false, aal2: false } };
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/admin/site'));
  await waitFor(() => expect(screen.queryByText('Chains Club')).not.toBeInTheDocument());
});
