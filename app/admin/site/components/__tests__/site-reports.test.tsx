import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SitePlayerClaim, SitePlayerReport } from '@/lib/types/player-claim';
import { SiteClaims } from '../site-claims';

const mockRouter = { replace: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
const mockToast = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));

const claim: SitePlayerClaim = {
  id: '11111111-1111-4111-8111-111111111111',
  userId: 'aaaaaaaa-1111-4111-8111-111111111111',
  email: 'holder@example.com',
  accountAvailable: true,
  emailMatch: 'mismatch',
  claimedAt: '2026-12-17T18:30:00.000Z',
  player: { id: 'p184', player_number: 184, full_name: 'Sam Reed', nickname: null },
};
const report: SitePlayerReport = {
  id: '33333333-3333-4333-8333-333333333333',
  note: 'First line\n<b>bold</b> https://example.com/x',
  reportedAt: '2026-12-18T18:30:00.000Z',
  reporter: { userId: 'cccccccc-3333-4333-8333-333333333333', email: 'sam@example.com', accountAvailable: true, emailMatch: 'match' },
  claim,
};
const rival: SitePlayerReport = {
  ...report,
  id: '44444444-4444-4444-8444-444444444444',
  note: 'Me too',
  reporter: { ...report.reporter, userId: 'dddddddd-4444-4444-8444-444444444444', email: 'rival@example.com', emailMatch: 'mismatch' },
};
const moved: SitePlayerClaim = { ...claim, ...report.reporter, id: '55555555-5555-4555-8555-555555555555' };

const MOVE = 'Move to reporter sam@example.com, #184 Sam Reed';
const DISMISS = 'Dismiss report from sam@example.com on #184 Sam Reed';
const CHANGED = 'The report or the link has changed.';

type Lists = { claims: SitePlayerClaim[]; reports: SitePlayerReport[] };
let list: Lists;
let aal2: boolean;
let write: { status: number; body: unknown };
let fetchMock: jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  list = { claims: [claim], reports: [report] };
  aal2 = true;
  write = { status: 200, body: { success: true } };
  fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
    const { status, body } = init?.method
      ? write
      : { status: 200, body: url === '/api/site-admin/access' ? { isSiteAdmin: true, aal2 } : list };
    return { ok: status < 400, status, json: async () => body };
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

const writes = () =>
  fetchMock.mock.calls.filter(([, init]) => init?.method).map(([url, init]) => [init.method, url, JSON.parse(init.body)]);

async function rows() {
  return within(await screen.findByRole('list', { name: 'Open reports' })).getAllByRole('listitem');
}

async function decide(button: string, reason: string, submit: string) {
  const opener = await screen.findByRole('button', { name: button });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: reason } });
  fireEvent.click(within(dialog).getByRole('button', { name: submit }));
  return dialog;
}

const reasonsIn = (dialog: HTMLElement) =>
  within(dialog).getAllByRole('option').map((option) => option.getAttribute('value')).filter(Boolean);

it('shows both accounts, times, email hints and the note as plain text', async () => {
  render(<SiteClaims />);
  const [row] = await rows();
  for (const text of ['holder@example.com', 'sam@example.com', "Email doesn't match the one on file", 'Email matches the one on file']) {
    expect(within(row).getByText(text)).toBeInTheDocument();
  }
  expect([...row.querySelectorAll('time')].map((time) => time.dateTime)).toEqual([claim.claimedAt, report.reportedAt]);
  expect(within(row).getByText("Reporter's note").nextElementSibling?.textContent).toBe(report.note);
  expect(within(row).getAllByRole('link')).toEqual([within(row).getByRole('link', { name: '#184 Sam Reed' })]);
  expect(row.querySelector('b')).toBeNull();
  expect(within(row).queryByText('Also reported by')).not.toBeInTheDocument();
});

it('tells two accounts without an email apart by their IDs', async () => {
  list = {
    claims: [],
    reports: [{ ...report, claim: { ...claim, email: null }, reporter: { ...report.reporter, email: '  ' } }],
  };
  render(<SiteClaims />);
  const [row] = await rows();
  expect(within(row).getByText('Linked account').nextElementSibling).toHaveTextContent(claim.userId);
  expect(within(row).getByText('Reporter').nextElementSibling).toHaveTextContent(report.reporter.userId);
  fireEvent.click(within(row).getByRole('button', { name: `Move to reporter No email (${report.reporter.userId}), #184 Sam Reed` }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('Linked account').nextElementSibling).toHaveTextContent(`No email (${claim.userId})`);
  expect(within(dialog).getByText('Reporter').nextElementSibling).toHaveTextContent(`No email (${report.reporter.userId})`);
});

it('names the other reporters of the same player only', async () => {
  const elsewhere = { ...rival, id: 'r3', claim: { ...claim, id: 'c9', player: { ...claim.player, id: 'p9', player_number: 9 } } };
  list = { claims: [claim, elsewhere.claim], reports: [report, rival, elsewhere] };
  render(<SiteClaims />);
  const [first, second, third] = await rows();
  expect(within(first).getByText('Also reported by').nextElementSibling).toHaveTextContent(/^rival@example.com$/);
  expect(within(second).getByText('Also reported by').nextElementSibling).toHaveTextContent(/^sam@example.com$/);
  expect(within(third).queryByText('Also reported by')).not.toBeInTheDocument();
});

it('moves the link with the claim id shown, then lists the rival against the new holder', async () => {
  list = { claims: [claim], reports: [report, rival] };
  render(<SiteClaims />);
  await rows();
  list = { claims: [moved], reports: [{ ...rival, claim: moved }] };
  const dialog = await decide(MOVE, 'confirmed_in_person', 'Move to reporter');
  expect(dialog).toHaveTextContent('An email match is a hint, not proof.');
  expect(dialog).toHaveTextContent('Linked accountholder@example.comReportersam@example.com');
  expect(reasonsIn(dialog)).toEqual(['confirmed_in_person', 'confirmed_by_contact', 'evidence']);
  await waitFor(() => expect(screen.queryByText('holder@example.com')).not.toBeInTheDocument());
  const [row] = await rows();
  expect(within(row).getByText('sam@example.com')).toBeInTheDocument();
  expect(writes()).toEqual([
    ['POST', `/api/site-admin/player-reports/${report.id}`, { decision: 'move', claimId: claim.id, reason: 'confirmed_in_person' }],
  ]);
  expect(mockToast).toHaveBeenCalledWith({ title: 'Link moved', description: '#184 Sam Reed' });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Open reports' })).toHaveFocus());
});

it('dismisses a report with the claim id shown', async () => {
  render(<SiteClaims />);
  await rows();
  list = { claims: [claim], reports: [] };
  const dialog = await decide(DISMISS, 'holder_confirmed', 'Dismiss report');
  expect(reasonsIn(dialog)).toEqual(['not_confirmed', 'holder_confirmed', 'misuse']);
  expect(await screen.findByText('No open reports')).toBeInTheDocument();
  expect(writes()).toEqual([
    ['POST', `/api/site-admin/player-reports/${report.id}`, { decision: 'dismiss', claimId: claim.id, reason: 'holder_confirmed' }],
  ]);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Open reports' })).toHaveFocus());
});

it.each([
  ['move', MOVE, 'evidence', 'Move to reporter'],
  ['dismissal', DISMISS, 'not_confirmed', 'Dismiss report'],
])('shows a stale %s in the dialog and reloads the list behind it', async (_label, button, reason, submit) => {
  render(<SiteClaims />);
  await rows();
  list = { claims: [], reports: [] };
  write = { status: 409, body: { error: CHANGED } };
  const dialog = await decide(button, reason, submit);
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(CHANGED);
  expect(await screen.findByText('No open reports')).toBeInTheDocument();
  expect(mockToast).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Open reports' })).toHaveFocus());
});

it('cannot move to an unavailable reporter, but can dismiss', async () => {
  list = { claims: [claim], reports: [{ ...report, reporter: { ...report.reporter, accountAvailable: false } }] };
  render(<SiteClaims />);
  const [row] = await rows();
  expect(within(row).getByText('Account unavailable')).toBeInTheDocument();
  expect(within(row).getByRole('button', { name: MOVE })).toBeDisabled();
  expect(within(row).getByRole('button', { name: DISMISS })).toBeEnabled();
});

it('moves focus to the heading when the reporter became unavailable', async () => {
  render(<SiteClaims />);
  await rows();
  list = { claims: [claim], reports: [{ ...report, reporter: { ...report.reporter, accountAvailable: false } }] };
  write = { status: 409, body: { error: 'The reporting account is no longer available.' } };
  const dialog = await decide(MOVE, 'evidence', 'Move to reporter');
  await within(dialog).findByRole('alert');
  await screen.findByText('Account unavailable');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Open reports' })).toHaveFocus());
});

it('moves focus to the heading when the list reloads after the dialog closed', async () => {
  render(<SiteClaims />);
  await rows();
  let reload = () => {};
  const send = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (!init?.method) await new Promise<void>((resolve) => { reload = resolve; });
    return send(url, init);
  });
  list = { claims: [claim], reports: [{ ...report, reporter: { ...report.reporter, accountAvailable: false } }] };
  write = { status: 409, body: { error: 'The reporting account is no longer available.' } };
  const dialog = await decide(MOVE, 'evidence', 'Move to reporter');
  await within(dialog).findByRole('alert');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.getByRole('button', { name: MOVE })).toHaveFocus());
  reload();
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Open reports' })).toHaveFocus());
});

it('keeps focus on the submit button and ignores repeats while sending', async () => {
  render(<SiteClaims />);
  await rows();
  let answer = () => {};
  const send = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method) await new Promise<void>((resolve) => { answer = resolve; });
    return send(url, init);
  });
  write = { status: 409, body: { error: CHANGED } };
  fireEvent.click(screen.getByRole('button', { name: MOVE }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'evidence' } });
  const submit = within(dialog).getByRole('button', { name: 'Move to reporter' });
  submit.focus();
  fireEvent.click(submit);
  // jsdom keeps focus on a disabled button, so check the attribute a browser would act on.
  expect(submit).toBeEnabled();
  expect(submit).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(submit);
  answer();
  await within(dialog).findByRole('alert');
  expect(writes()).toHaveLength(1);
  expect(submit).toHaveFocus();
});

it('can move away from an unavailable holder', async () => {
  list = { claims: [], reports: [{ ...report, claim: { ...claim, accountAvailable: false } }] };
  render(<SiteClaims />);
  const [row] = await rows();
  expect(within(row).getByText('Account unavailable')).toBeInTheDocument();
  expect(within(row).getByRole('button', { name: MOVE })).toBeEnabled();
});

it('drops the reports when access is lost during a decision', async () => {
  render(<SiteClaims />);
  await rows();
  write = { status: 403, body: { error: 'Forbidden' } };
  aal2 = false;
  await decide(MOVE, 'evidence', 'Move to reporter');
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/admin/site'));
  expect(screen.queryByText('sam@example.com')).not.toBeInTheDocument();
});
