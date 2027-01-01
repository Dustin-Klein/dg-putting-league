import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EventWithDetails } from '@/lib/types/event';
import EventPage from '../page';

jest.mock('../components', () => ({
  EventHeader: ({ onStatusUpdate, qualificationSaves }: { onStatusUpdate: () => void; qualificationSaves: number }) => (
    <>
      <button type="button" onClick={onStatusUpdate}>Change status</button>
      <p>Header saves {qualificationSaves}</p>
    </>
  ),
  BracketSection: ({ isAdmin, onEventChanged }: { isAdmin: boolean; onEventChanged: () => void }) => (
    <div>
      <p>Bracket {isAdmin ? 'admin' : 'public'}</p>
      <button type="button" onClick={onEventChanged}>Refresh bracket</button>
    </div>
  ),
  TeamDisplay: () => null,
  PlayerManagement: ({ onQualificationSaved }: { onQualificationSaved: () => void }) => (
    <button type="button" onClick={onQualificationSaved}>Save qualification</button>
  ),
  ResultsDisplay: () => null,
  PayoutsDisplay: () => null,
}));
jest.mock('../components/event-bracket-context', () => ({
  EventBracketProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('../components/event-handicap', () => ({
  EventHandicapProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  EventHandicapSummary: () => null,
  EntryZoneCell: () => null,
}));
jest.mock('../components/second-chance', () => ({
  SecondChancePanel: () => <p>Second chance panel</p>,
  SecondChanceRosterPanel: () => null,
}));
jest.mock('../components/event-stats-tab', () => ({ EventStatsTab: () => null }));

const EVENT_ID = 'event-1';

function bracketEvent(viewerIsAdmin: boolean) {
  return {
    id: EVENT_ID,
    league_id: 'league-1',
    status: 'bracket',
    viewer_is_admin: viewerIsAdmin,
    handicap_enabled: false,
    link_type: null,
    double_grand_final: false,
    players: [],
    teams: [],
  } as unknown as EventWithDetails;
}

function response(status: number, body: unknown, init: { contentType?: string; redirected?: boolean } = {}) {
  const contentType = init.contentType ?? 'application/json';
  return {
    ok: status >= 200 && status < 300,
    status,
    type: 'basic',
    redirected: init.redirected ?? false,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    json: async () => body,
  } as unknown as Response;
}

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function renderAsAdmin() {
  fetchMock.mockResolvedValueOnce(response(200, bracketEvent(true)));
  const view = render(<EventPage params={Promise.resolve({ eventId: EVENT_ID })} />);
  expect(await screen.findByText('Bracket admin')).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Stats' })).toBeInTheDocument();
  expect(screen.getByText('Second chance panel')).toBeInTheDocument();
  return view;
}

function expectFailureUi() {
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't open this event");
  expect(screen.queryByText(/^Bracket /)).not.toBeInTheDocument();
  expect(screen.queryByText('Second chance panel')).not.toBeInTheDocument();
}

it('tells the header when a qualification score is saved in the roster', async () => {
  fetchMock.mockResolvedValueOnce(response(200, { ...bracketEvent(true), status: 'pre-bracket' }));
  render(<EventPage params={Promise.resolve({ eventId: EVENT_ID })} />);
  expect(await screen.findByText('Header saves 0')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save qualification' }));
  expect(screen.getByText('Header saves 1')).toBeInTheDocument();
});

it('drops admin controls when a quiet refresh returns the public view', async () => {
  await renderAsAdmin();
  fetchMock.mockResolvedValueOnce(response(200, bracketEvent(false)));

  await userEvent.click(screen.getByRole('button', { name: 'Refresh bracket' }));

  expect(await screen.findByText('Bracket public')).toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: 'Stats' })).not.toBeInTheDocument();
  expect(screen.queryByText('Second chance panel')).not.toBeInTheDocument();
});

it('drops admin controls when a status change returns the public view', async () => {
  await renderAsAdmin();
  fetchMock.mockResolvedValueOnce(response(200, bracketEvent(false)));

  await userEvent.click(screen.getByRole('button', { name: 'Change status' }));

  expect(await screen.findByText('Bracket public')).toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: 'Stats' })).not.toBeInTheDocument();
});

it.each([
  ['a 403 on a status change', 'Change status', () => response(403, { error: 'Forbidden' })],
  ['a 401 on a quiet refresh', 'Refresh bracket', () => response(401, { error: 'Unauthorized' })],
  ['a 404 on a quiet refresh', 'Refresh bracket', () => response(404, { error: 'Not found' })],
  [
    'a redirect to the sign-in page',
    'Refresh bracket',
    () => response(200, null, { contentType: 'text/html; charset=utf-8', redirected: true }),
  ],
])('clears the event and shows the failure UI on %s', async (_label, button, denied) => {
  await renderAsAdmin();
  fetchMock.mockResolvedValueOnce(denied());

  await userEvent.click(screen.getByRole('button', { name: button }));

  await waitFor(expectFailureUi);
});

it('keeps the current view when a refresh fails transiently', async () => {
  await renderAsAdmin();
  fetchMock.mockResolvedValueOnce(response(500, { error: 'boom' }));
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

  await userEvent.click(screen.getByRole('button', { name: 'Refresh bracket' }));
  await userEvent.click(screen.getByRole('button', { name: 'Change status' }));

  expect(await screen.findByText('Bracket admin')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('ignores an older admin response that lands after a newer denial', async () => {
  await renderAsAdmin();
  let resolveSlow!: (value: Response) => void;
  fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => { resolveSlow = resolve; }));
  fetchMock.mockResolvedValueOnce(response(403, { error: 'Forbidden' }));

  await userEvent.click(screen.getByRole('button', { name: 'Refresh bracket' }));
  await userEvent.click(screen.getByRole('button', { name: 'Refresh bracket' }));
  await waitFor(expectFailureUi);

  await act(async () => {
    resolveSlow(response(200, bracketEvent(true)));
  });
  expectFailureUi();
});

it('ignores a response that lands after unmount', async () => {
  const { unmount } = await renderAsAdmin();
  let resolveSlow!: (value: Response) => void;
  fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => { resolveSlow = resolve; }));
  const errorsBefore = jest.mocked(console.error).mock.calls.length;

  await userEvent.click(screen.getByRole('button', { name: 'Refresh bracket' }));
  unmount();

  await act(async () => {
    resolveSlow(response(403, { error: 'Forbidden' }));
  });
  expect(jest.mocked(console.error).mock.calls.length).toBe(errorsBefore);
});
