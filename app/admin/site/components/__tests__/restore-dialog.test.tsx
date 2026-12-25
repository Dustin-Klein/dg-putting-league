import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { RestoreConflict, Restored } from '@/lib/types/deletion-copy';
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
const twin: DeletedItem = { ...event, id: 2, targetId: '22222222-2222-4222-8222-222222222222' };
const league: DeletedItem = { ...event, id: 1, kind: 'league', targetId: '33333333-3333-4333-8333-333333333333', label: 'Chains Club' };
const EVENT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const EVENT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

type Reply = { status?: number; body: unknown };
let items: DeletedItem[];
let access: Reply;
let restore: jest.Mock<Promise<Reply> | Reply, [string, Record<string, unknown>]>;

const restored = (item: DeletedItem, extra: Partial<Restored> = {}): Reply => {
  items = items.map((other) => (other === item ? { ...other, restored: true } : other));
  return { body: { kind: item.kind, targetId: item.targetId, label: item.label, adminsSkipped: 0, ownerless: false, lendLanes: false, ...extra } };
};
const conflict = (...details: RestoreConflict[]): Reply => ({ status: 409, body: { error: 'Cannot restore this copy', details } });

beforeEach(() => {
  jest.clearAllMocks();
  items = [event, twin, league];
  access = { body: { isSiteAdmin: true, aal2: true } };
  restore = jest.fn();
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const { status = 200, body } =
      url === '/api/site-admin/access' ? access
      : init?.method === 'POST' ? await restore(url, JSON.parse(init.body as string))
      : { body: { items } };
    return { ok: status < 400, status, json: async () => body };
  }) as unknown as typeof fetch;
});

const row = (item: DeletedItem) =>
  screen.getByRole('list', { name: 'Deleted items' }).querySelectorAll<HTMLElement>(':scope > li')[items.findIndex((i) => i.id === item.id)];

async function openDialog(item: DeletedItem) {
  render(<SiteDeleted />);
  await screen.findByRole('list', { name: 'Deleted items' });
  fireEvent.click(within(row(item)).getByRole('button', { name: `Restore ${item.label}` }));
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'correction' } });
  const submit = dialog.getByRole('button', { name: `Restore ${item.kind}` });
  return { dialog, submit };
}

const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

it('restores the chosen one of two items that share a label, once, and reloads the list', async () => {
  let finish!: () => void;
  restore.mockImplementation(() => new Promise((resolve) => { finish = () => resolve(restored(twin)); }));
  const { dialog, submit } = await openDialog(twin);
  expect(dialog.getByText('Show ID')).toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'Copy event ID', hidden: true }).parentElement).toHaveTextContent(twin.targetId);

  fireEvent.click(submit);
  fireEvent.submit(submit.closest('form')!);
  finish();

  const notice = await screen.findByRole('group', { name: `Event restored: ${twin.label}` });
  expect(within(notice).getByText('2026-12-15')).toHaveClass('whitespace-nowrap');
  expect(restore.mock.calls).toEqual([['/api/site-admin/deleted/2/restore', { reason: 'correction' }]]);
  expect(within(notice).getByRole('link', { name: `View event ${twin.label}` })).toHaveAttribute('href', `/admin/event/${twin.targetId}`);
  await waitFor(() => expect(within(row(twin)).getByText('Restored')).toBeInTheDocument());
  expect(within(row(event)).queryByText('Restored')).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(notice).toHaveFocus();

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  fireEvent.click(await screen.findByRole('button', { name: `Dismiss notice for ${twin.label}` }));
  expect(screen.queryByRole('group', { name: /Event restored/ })).not.toBeInTheDocument();
});

it('returns focus to the button that opened it when cancelled', async () => {
  render(<SiteDeleted />);
  await screen.findByRole('list', { name: 'Deleted items' });
  const button = within(row(twin)).getByRole('button', { name: /^Restore/ });
  button.focus();
  fireEvent.click(button);
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(button).toHaveFocus());
});

it('lists what is left to do, and keeps earlier notices', async () => {
  restore.mockImplementationOnce(() => restored(league, { ownerless: true, adminsSkipped: 2 }));
  const { submit } = await openDialog(league);
  fireEvent.click(submit);
  const first = await screen.findByRole('group', { name: 'League restored: Chains Club' });
  expect(within(first).getByRole('link', { name: 'Manage league Chains Club' })).toHaveAttribute('href', `/admin/leagues/${league.targetId}`);
  expect(first).toHaveTextContent(/no owner/);
  expect(within(first).getByRole('link', { name: 'Leagues' })).toHaveAttribute('href', '/admin/site/leagues');
  expect(first).toHaveTextContent(/2 admins weren't added back/);
  expect(first).not.toHaveTextContent(/second chance/);

  restore.mockImplementationOnce(() => restored(event, { lendLanes: true }));
  fireEvent.click(within(row(event)).getByRole('button', { name: /^Restore/ }));
  const dialog = within(await screen.findByRole('dialog'));
  type(dialog.getByLabelText('Reason'), 'cleanup');
  fireEvent.click(dialog.getByRole('button', { name: 'Restore event' }));
  expect(await screen.findByRole('group', { name: /^Event restored/ })).toHaveTextContent(/Lanes lent to the second chance/);
  expect(first).toBeInTheDocument();
});

it('fixes a name and two codes with the same label in place', async () => {
  const code = (eventId: string): RestoreConflict => ({ kind: 'access_code_taken', eventId, label: '2026-12-15' });
  restore.mockImplementationOnce(() => conflict({ kind: 'league_name_taken', name: 'Chains Club', city: 'Austin' }, code(EVENT_A), code(EVENT_B)));
  const { dialog, submit } = await openDialog(league);
  fireEvent.click(submit);

  const name = await dialog.findByLabelText('New league name');
  const first = dialog.getByRole('textbox', { name: 'New access code for 2026-12-15 (1 of 2)' });
  const second = dialog.getByRole('textbox', { name: 'New access code for 2026-12-15 (2 of 2)' });
  for (const [n, id] of [[1, EVENT_A], [2, EVENT_B]]) {
    expect(dialog.getByRole('button', { name: `Copy event ID for 2026-12-15 (${n} of 2)`, hidden: true }).parentElement).toHaveTextContent(String(id));
  }
  expect(dialog.getByRole('group', { name: 'What to fix' })).toHaveFocus();
  expect(dialog.getByLabelText('Reason')).toHaveValue('correction');
  expect(name).toHaveValue('Chains Club');
  expect(name).toHaveAccessibleDescription(/Another league in Austin/);
  expect(dialog.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
  await waitFor(() => expect(name).toBeEnabled());
  expect(submit).toBeDisabled();

  type(name, 'Chains Club 2');
  type(first, 'abc');
  expect(first).toHaveAccessibleDescription('Use at least 6 characters.');
  type(first, 'TAKEN1');
  type(second, 'taken1');
  expect(second).toHaveAccessibleDescription('Give each event a different code.');
  expect(submit).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Generate code for 2026-12-15 (2 of 2)' }));
  expect((second as HTMLInputElement).value).toMatch(/^[A-Z2-9]{6}$/);
  const generated = (second as HTMLInputElement).value.toLowerCase();

  // Only the first code is still taken: the values that worked stay on screen and are sent again.
  restore.mockImplementationOnce(() => conflict(code(EVENT_A)));
  fireEvent.click(submit);
  await waitFor(() => expect(first).toHaveAccessibleDescription('Another event already uses this code.'));
  await waitFor(() => expect(first).toBeEnabled());
  expect(submit).toBeDisabled();
  expect(name).toHaveValue('Chains Club 2');
  type(first, 'fresh1');

  restore.mockImplementationOnce(() => restored(league));
  fireEvent.click(submit);
  expect(await screen.findByRole('group', { name: 'League restored: Chains Club 2' })).toBeInTheDocument();
  expect(restore.mock.calls.map(([, body]) => body)).toEqual([
    { reason: 'correction' },
    { reason: 'correction', leagueName: 'Chains Club 2', accessCodes: { [EVENT_A]: 'taken1', [EVENT_B]: generated } },
    { reason: 'correction', leagueName: 'Chains Club 2', accessCodes: { [EVENT_A]: 'fresh1', [EVENT_B]: generated } },
  ]);
});

describe('conflicts that need something else first', () => {
  async function blocked(...details: RestoreConflict[]) {
    restore.mockImplementation(() => conflict(...details));
    const { dialog, submit } = await openDialog(event);
    fireEvent.click(submit);
    const problems = await dialog.findByRole('group', { name: 'What to fix' });
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled());
    expect(submit).toBeDisabled();
    expect(dialog.getByRole('alert')).toHaveTextContent("This event can't be restored yet. Nothing was changed.");
    expect(dialog.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
    return problems;
  }

  it('names the deleted league and shows its id', async () => {
    const problems = await blocked({ kind: 'league_missing', copy: { id: 1, label: 'Chains Club' } });
    expect(problems).toHaveTextContent('The league is deleted too. Restore it first:Chains Club');
    expect(within(problems).getByRole('button', { name: 'Copy league ID', hidden: true }).parentElement).toHaveTextContent(league.targetId);
  });

  it('copes with a main event that has no copy or is not listed', async () => {
    const problems = await blocked({ kind: 'main_event_missing', copy: null }, { kind: 'league_missing', copy: { id: 99, label: 'Old Club' } });
    expect(problems).toHaveTextContent('The main event no longer exists and has no saved copy');
    expect(problems).toHaveTextContent('Restore it first:Old Club');
    expect(within(problems).queryByText('Show ID')).not.toBeInTheDocument();
  });

  it('links to the events of the league whose second chance was replaced', async () => {
    const problems = await blocked({ kind: 'second_chance_replaced', leagueId: league.targetId });
    expect(within(problems).getByRole('link', { name: /View this league's events/ }))
      .toHaveAttribute('href', `/admin/site/events?leagueId=${league.targetId}`);
  });

  it('lists missing players and incompatible details, and stays blocked once a code is fixed', async () => {
    const problems = await blocked(
      { kind: 'players_missing', playerIds: [EVENT_A, EVENT_B] },
      { kind: 'incompatible', detail: 'Removed columns in lanes: old_label' },
      { kind: 'access_code_taken', eventId: event.targetId, label: '2026-12-15' }
    );
    expect(problems).toHaveTextContent('2 players in this event no longer exist');
    expect(within(problems).getByRole('list', { name: 'Missing player IDs' })).toHaveTextContent(EVENT_B);
    expect(problems).toHaveTextContent('Removed columns in lanes: old_label');
    type(within(problems).getByRole('textbox', { name: 'New access code for 2026-12-15' }), 'fresh1');
    expect(screen.getByRole('button', { name: 'Restore event' })).toBeDisabled();
  });
});

it.each(['Already restored or id already taken', 'A newer copy exists. Reload the list before restoring.'])(
  'offers a reload for: %s',
  async (error) => {
    restore.mockImplementation(() => {
      restored(event);
      return { status: 409, body: { error } };
    });
    const { dialog, submit } = await openDialog(event);
    fireEvent.click(submit);
    expect(await dialog.findByRole('alert')).toHaveTextContent(error);
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Reload' })).toBeEnabled());
    fireEvent.click(dialog.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(within(row(event)).getByText('Restored')).toBeInTheDocument());
  }
);

it('drops the list and returns to the gate when access is lost while restoring', async () => {
  restore.mockImplementation(() => ({ status: 403, body: { error: 'Forbidden' } }));
  access = { body: { isSiteAdmin: false, aal2: false } };
  const { submit } = await openDialog(event);
  fireEvent.click(submit);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/admin/site'));
  await waitFor(() => expect(screen.queryByText('Chains Club')).not.toBeInTheDocument());
});
