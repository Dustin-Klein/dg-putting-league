import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SiteLeagueCoverage, SiteOwnerRow } from '@/lib/types/site-admin';
import { coverageLabel } from '../coverage-dialog';
import { SiteOwners } from '../site-owners';

const mockToast = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));
const mockRouter = { replace: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));

const tuesday = { id: '33333333-3333-4333-8333-333333333333', name: 'Tuesday Putts', city: null };
const wednesday = { id: 'wed', name: 'Wednesday Putts', city: 'Austin' };
const base: SiteOwnerRow = {
  userId: '11111111-1111-4111-8111-111111111111',
  email: 'owner@example.com',
  coverage: null,
  subscribed: false,
  nightsUsed: 0,
  leagues: [tuesday],
};
const other: SiteOwnerRow = {
  ...base,
  userId: '22222222-2222-4222-8222-222222222222',
  email: 'other@example.com',
  leagues: [{ id: 'fri', name: 'Friday Putts', city: null }],
};
const CHANGE = 'Change coverage for owner@example.com';

let stored: SiteOwnerRow[];
let list: () => Promise<{ status: number; body: unknown }>;
let writes: unknown[];
let writeReply: { status: number; body: unknown } | null;

beforeEach(() => {
  jest.clearAllMocks();
  writes = [];
  writeReply = null;
  list = async () => ({ status: 200, body: { limitsOn: true, owners: stored } });
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    let reply: { status: number; body: unknown };
    if (url === '/api/site-admin/owners') reply = await list();
    else if (url === '/api/site-admin/access') reply = { status: 200, body: { isSiteAdmin: true, aal2: true } };
    else if (url === `/api/site-admin/owners/${base.userId}/coverage` && init?.method === 'PUT') {
      const body = JSON.parse(init.body as string);
      writes.push(body);
      if (!writeReply) stored = stored.map((row) => (row.userId === base.userId ? { ...row, coverage: body.coverage } : row));
      reply = writeReply ?? { status: 200, body: { coverage: body.coverage } };
    } else throw new Error(`unexpected ${url}`);
    return { ok: reply.status < 400, status: reply.status, json: async () => reply.body };
  }) as unknown as typeof fetch;
});

async function open(coverage: SiteLeagueCoverage | null) {
  stored = [{ ...base, coverage }];
  render(<SiteOwners />);
  fireEvent.click(await screen.findByRole('button', { name: CHANGE }));
  return within(await screen.findByRole('dialog'));
}

type Dialog = Awaited<ReturnType<typeof open>>;
const choose = (dialog: Dialog, name: string) => fireEvent.click(dialog.getByRole('radio', { name }));
const pickReason = (dialog: Dialog, value = 'coverage') =>
  fireEvent.change(dialog.getByLabelText('Reason'), { target: { value } });
const card = (name = 'Tuesday Putts') =>
  within(screen.getByRole('link', { name, hidden: true }).closest('ol > li') as HTMLElement);

it.each([
  [null, 'No complimentary coverage'],
  [{ through: null }, 'Complimentary'],
  [{ through: '2027-06-30' }, 'Complimentary through Jun 30, 2027'],
  [{ through: '2026-12-31' }, 'Complimentary through Dec 31, 2026'],
  [{ through: '2026-12-30' }, 'Complimentary coverage ended Dec 30, 2026'],
])('labels coverage %j', (coverage, label) => {
  expect(coverageLabel(coverage, new Date('2027-01-01T00:30:00Z'))).toBe(label);
});

it('sets coverage with no end date and updates the row', async () => {
  const dialog = await open(null);
  expect(card().getByText('No complimentary coverage')).toBeInTheDocument();
  expect(dialog.getByRole('radio', { name: 'No coverage' })).toBeChecked();
  expect(dialog.getByText(/Nights created while covered count toward the 2 free ones\./)).toBeInTheDocument();
  pickReason(dialog, 'organizer_request');
  expect(dialog.getByRole('button', { name: 'Remove coverage' })).toBeDisabled();

  choose(dialog, 'No end date');
  fireEvent.click(dialog.getByRole('button', { name: 'Save coverage' }));
  expect(await screen.findByText('Complimentary')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(writes).toEqual([{ coverage: { through: null }, reason: 'organizer_request' }]);
  expect(mockToast).toHaveBeenCalledWith({ title: 'Owner coverage set' });
});

it('requires a date and a reason to cover through a date', async () => {
  const dialog = await open({ through: null });
  choose(dialog, 'Through a date');
  pickReason(dialog);
  const save = dialog.getByRole('button', { name: 'Save coverage' });
  expect(save).toBeDisabled();
  fireEvent.change(dialog.getByLabelText('Last covered date'), { target: { value: '2999-06-30' } });
  expect(dialog.queryByText(/in the past/)).not.toBeInTheDocument();
  pickReason(dialog, '');
  expect(save).toBeDisabled();
  pickReason(dialog);
  fireEvent.click(save);

  expect(await screen.findByText('Complimentary through Jun 30, 2999')).toBeInTheDocument();
  expect(writes).toEqual([{ coverage: { through: '2999-06-30' }, reason: 'coverage' }]);
});

it('starts from the current date, blocks an unchanged save and warns about a past date', async () => {
  const dialog = await open({ through: '2999-06-30' });
  pickReason(dialog);
  const date = dialog.getByLabelText('Last covered date');
  const save = dialog.getByRole('button', { name: 'Save coverage' });
  expect(date).toHaveValue('2999-06-30');
  expect(save).toBeDisabled();
  fireEvent.change(date, { target: { value: '2020-01-31' } });
  expect(dialog.getByText(/This date is in the past/)).toBeInTheDocument();
  expect(save).toBeEnabled();
});

it.each([
  ['2026-12-20', true],
  ['2026-12-21', false],
])('on the evening of Dec 21, calls %s past: %s', async (day, past) => {
  jest.useFakeTimers({ now: new Date(2026, 11, 21, 23, 30), advanceTimers: true });
  try {
    const dialog = await open({ through: day });
    expect(dialog.queryAllByText('This date is in the past.')).toHaveLength(past ? 1 : 0);
  } finally {
    jest.useRealTimers();
  }
});

it.each([
  [{ through: null }, 'No end date'],
  [{ through: '2999-06-30' }, 'Through a date'],
  [null, 'No coverage'],
])('focuses the current setting on opening with %j', async (coverage, name) => {
  const dialog = await open(coverage);
  expect(dialog.getByRole('radio', { name })).toHaveFocus();
});

it('removes coverage', async () => {
  const dialog = await open({ through: '2999-06-30' });
  choose(dialog, 'No coverage');
  expect(dialog.queryByLabelText('Last covered date')).not.toBeInTheDocument();
  pickReason(dialog, 'cleanup');
  fireEvent.click(dialog.getByRole('button', { name: 'Remove coverage' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(card().getByText('No complimentary coverage')).toBeInTheDocument();
  expect(writes).toEqual([{ coverage: null, reason: 'cleanup' }]);
  expect(mockToast).toHaveBeenCalledWith({ title: 'Owner coverage removed' });
});

it('shows the saved coverage even when the refresh after it fails', async () => {
  const dialog = await open(null);
  choose(dialog, 'No end date');
  pickReason(dialog);
  list = async () => ({ status: 500, body: { error: 'Internal server error' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Save coverage' }));
  expect(await screen.findByText(/Couldn't refresh/)).toBeInTheDocument();
  expect(card().getByText('Complimentary')).toBeInTheDocument();
});

it('ignores a list requested before the save that arrives after it', async () => {
  const dialog = await open(null);
  choose(dialog, 'No end date');
  pickReason(dialog);
  // A failed save with a stale row offers Reload, which starts the older request.
  writeReply = { status: 404, body: { error: 'This account no longer owns a league.' } };
  fireEvent.click(dialog.getByRole('button', { name: 'Save coverage' }));
  const before = stored;
  let release!: () => void;
  list = () => new Promise((resolve) => (release = () => resolve({ status: 200, body: { limitsOn: true, owners: before } })));
  fireEvent.click(await dialog.findByRole('button', { name: 'Reload' }));

  writeReply = null;
  list = async () => ({ status: 200, body: { limitsOn: true, owners: stored } });
  fireEvent.click(screen.getByRole('button', { name: CHANGE }));
  const again = within(await screen.findByRole('dialog'));
  choose(again, 'No end date');
  pickReason(again);
  fireEvent.click(again.getByRole('button', { name: 'Save coverage' }));
  expect(await screen.findByText('Complimentary')).toBeInTheDocument();
  await act(async () => release());
  expect(card().getByText('Complimentary')).toBeInTheDocument();
});

it('keeps the dialog and the choice when the save fails', async () => {
  const dialog = await open(null);
  choose(dialog, 'No end date');
  pickReason(dialog);
  writeReply = { status: 500, body: { error: 'Internal server error' } };
  fireEvent.click(dialog.getByRole('button', { name: 'Save coverage' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent('Internal server error');
  expect(dialog.getByRole('radio', { name: 'No end date' })).toBeChecked();
  expect(card().getByText('No complimentary coverage')).toBeInTheDocument();
});

it('names the owner and says one league is covered with any later ones', async () => {
  const dialog = await open(null);
  expect(dialog.getByRole('heading', { name: 'Coverage for owner@example.com' })).toBeInTheDocument();
  expect(dialog.getByText(/This covers the league they own and any they create later\./)).toBeInTheDocument();
  expect(dialog.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Tuesday Putts']);
});

it('lists every league of the owner while filtered and updates only their row before the reload', async () => {
  const thursday = { id: 'thu', name: 'Thursday Putts', city: null };
  stored = [{ ...base, coverage: { through: '2999-06-30' }, leagues: [tuesday, wednesday, thursday] }, other];
  render(<SiteOwners />);
  fireEvent.change(await screen.findByLabelText('Find an owner'), { target: { value: 'tuesday' } });
  fireEvent.click(screen.getByRole('button', { name: CHANGE }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Tuesday Putts',
    'Wednesday Putts · Austin',
    'Thursday Putts',
  ]);
  expect(dialog.getByText(/This covers all 3 leagues they own and any they create later\./)).toBeInTheDocument();
  choose(dialog, 'No coverage');
  expect(dialog.getByText(/Removing coverage affects all 3 leagues they own and any they create later\./)).toBeInTheDocument();
  choose(dialog, 'No end date');
  pickReason(dialog);

  let release!: () => void;
  list = () => new Promise((resolve) => (release = () => resolve({ status: 200, body: { limitsOn: true, owners: stored } })));
  fireEvent.click(dialog.getByRole('button', { name: 'Save coverage' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.change(screen.getByLabelText('Find an owner'), { target: { value: '' } });
  expect(card().getByText('Complimentary')).toBeInTheDocument();
  expect(card('Friday Putts').getByText('No complimentary coverage')).toBeInTheDocument();
  await act(async () => release());
  expect(card().getByText('Complimentary')).toBeInTheDocument();
});

it.each([null, ' '])('names the account by its ID when its email is %j', async (email) => {
  stored = [{ ...base, email }];
  render(<SiteOwners />);
  fireEvent.click(await screen.findByRole('button', { name: `Change coverage for account ${base.userId}` }));
  expect(await screen.findByRole('heading', { name: 'Coverage for account without email' })).toBeInTheDocument();
});

/** Opens the dialog while a reload is still running, ready to save "No end date". */
async function openDuringReload() {
  const first = await open(null);
  choose(first, 'No end date');
  pickReason(first);
  writeReply = { status: 404, body: { error: 'This account no longer owns a league.' } };
  fireEvent.click(first.getByRole('button', { name: 'Save coverage' }));
  let release!: (owners: SiteOwnerRow[]) => void;
  list = () => new Promise((resolve) => (release = (owners) => resolve({ status: 200, body: { limitsOn: true, owners } })));
  fireEvent.click(await first.findByRole('button', { name: 'Reload' }));
  fireEvent.click(screen.getByRole('button', { name: CHANGE }));
  const dialog = within(await screen.findByRole('dialog'));
  choose(dialog, 'No end date');
  pickReason(dialog);
  writeReply = null;
  writes = [];
  return { dialog, finishReload: (owners: SiteOwnerRow[]) => act(async () => release((stored = owners))) };
}

it.each<[string, SiteOwnerRow[], string]>([
  ['a league is added', [{ ...base, leagues: [tuesday, wednesday] }], "This owner's leagues changed. Close this and open it again to review them."],
  ['coverage changes', [{ ...base, coverage: { through: '2999-06-30' } }], "This owner's coverage changed. Close this and open it again to review it."],
  ['the last league goes', [{ ...other, leagues: [tuesday] }], 'This account no longer owns a league.'],
])('blocks saving when %s under the open dialog', async (_name, after, message) => {
  const { dialog, finishReload } = await openDuringReload();
  const save = dialog.getByRole('button', { name: 'Save coverage' });
  expect(save).toBeEnabled();
  await finishReload(after);
  expect(dialog.getByRole('alert')).toHaveTextContent(message);
  expect(dialog.getByRole('heading', { name: 'Coverage for owner@example.com' })).toBeInTheDocument();
  expect(save).toBeDisabled();
  fireEvent.submit(save.closest('form')!);
  expect(writes).toEqual([]);
});

it('allows saving after reopening with the new scope', async () => {
  const { dialog, finishReload } = await openDuringReload();
  await finishReload([{ ...base, leagues: [tuesday, wednesday] }]);
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: CHANGE }));
  const again = within(await screen.findByRole('dialog'));
  expect(again.getAllByRole('listitem')).toHaveLength(2);
  expect(again.queryByRole('alert')).not.toBeInTheDocument();
  choose(again, 'No end date');
  pickReason(again);
  expect(again.getByRole('button', { name: 'Save coverage' })).toBeEnabled();
});

it('keeps saving possible when a reload changes neither leagues nor coverage', async () => {
  const { dialog, finishReload } = await openDuringReload();
  await finishReload([{ ...base, leagues: [{ ...tuesday, name: 'Renamed Putts' }] }]);
  expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'Save coverage' })).toBeEnabled();
});

it('does not report its own save when a reload shows it first', async () => {
  const { dialog, finishReload } = await openDuringReload();
  const respond = global.fetch;
  let finishSave!: () => void;
  const held = new Promise<void>((resolve) => (finishSave = resolve));
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const reply = await respond(url, init);
    if (init?.method === 'PUT') await held;
    return reply;
  }) as unknown as typeof fetch;
  const save = dialog.getByRole('button', { name: 'Save coverage' });
  fireEvent.click(save);
  await finishReload([{ ...base, coverage: { through: null } }]);
  expect(card().getByText('Complimentary')).toBeInTheDocument();
  expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
  expect(save).toBeEnabled();
  await act(async () => finishSave());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('lets the keyboard reach the league list without taking the opening focus', async () => {
  const dialog = await open({ through: null });
  expect(dialog.getByRole('list', { name: 'Leagues they own' })).toHaveAttribute('tabindex', '0');
  expect(dialog.getByRole('radio', { name: 'No end date' })).toHaveFocus();
});

it.each([true, false])('mentions the subscription only for a subscriber: %s', async (subscribed) => {
  stored = [{ ...base, subscribed }];
  render(<SiteOwners />);
  fireEvent.click(await screen.findByRole('button', { name: CHANGE }));
  const dialog = within(await screen.findByRole('dialog'));
  const count = subscribed ? 1 : 0;
  expect(card().queryAllByText('Subscribed')).toHaveLength(count);
  expect(card().getByText('No complimentary coverage')).toBeInTheDocument();
  expect(dialog.queryAllByText("They also have a subscription. This doesn't change or cancel it.")).toHaveLength(count);

  choose(dialog, 'No end date');
  pickReason(dialog);
  list = () => new Promise(() => {});
  fireEvent.click(dialog.getByRole('button', { name: 'Save coverage' }));
  expect(await screen.findByText('Complimentary')).toBeInTheDocument();
  expect(card().queryAllByText('Subscribed')).toHaveLength(count);
});
