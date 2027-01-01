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
  PlayerManagement: ({
    event,
    onPlayersUpdate,
    onQualificationSaved,
    onPaymentSaved,
    onRefresh,
  }: {
    event: EventWithDetails;
    onPlayersUpdate: (players: EventWithDetails['players']) => void;
    onQualificationSaved: () => void;
    onPaymentSaved?: () => void;
    onRefresh: () => void;
  }) => (
    <div>
      <p>Qualifying dist {event.qualification_distance_ft ?? 'none'}</p>
      <ul aria-label="Roster snapshot">
        {event.players.map((p) => (
          <li key={p.id}>
            {p.id}:z={p.zone ?? 'none'}:ft={p.putt_distance_ft ?? 'none'}:ovr={String(p.distance_override ?? false)}:ex={String(p.exclude_from_handicap ?? false)}:pay={p.payment_type ?? 'unpaid'}
          </li>
        ))}
      </ul>
      <button type="button" onClick={onQualificationSaved}>Save qualification</button>
      <button type="button" onClick={onPaymentSaved}>Save payment</button>
      <button type="button" onClick={onRefresh}>Refresh roster</button>
      <button
        type="button"
        onClick={() => onPlayersUpdate([
          ...event.players.map((p) => (p.id === 'ep-2' ? { ...p, payment_type: 'cash' as const } : p)),
          { id: 'ep-3', zone: 2, putt_distance_ft: 27, distance_override: false, payment_type: null } as EventWithDetails['players'][number],
        ])}
      >
        Mark ep-2 paid and add ep-3
      </button>
    </div>
  ),
  ResultsDisplay: () => null,
  PayoutsDisplay: () => null,
}));
jest.mock('../components/event-bracket-context', () => ({
  EventBracketProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('../components/event-handicap', () => ({
  EventHandicapProvider: ({
    children,
    onEntriesChanged,
  }: {
    children: React.ReactNode;
    onEntriesChanged: () => void;
  }) => (
    <>
      <button type="button" onClick={onEntriesChanged}>Save distances</button>
      {children}
    </>
  ),
  EventHandicapSummary: () => null,
  EntryZoneCell: () => null,
}));
jest.mock('../components/second-chance', () => ({
  SecondChancePanel: () => <p>Second chance panel</p>,
  SecondChanceRosterPanel: () => null,
}));
jest.mock('../components/event-stats-tab', () => ({ EventStatsTab: () => null }));
jest.mock('../components/starting-zones', () => ({
  StartingZonesCard: ({
    qualificationSaves,
    paymentSaves,
    distanceSaves,
    onZonesConfirmed,
  }: {
    qualificationSaves: number;
    paymentSaves: number;
    distanceSaves: number;
    onZonesConfirmed: () => void;
  }) => (
    <div>
      <p>Starting zones q={qualificationSaves} p={paymentSaves} d={distanceSaves}</p>
      <button type="button" onClick={onZonesConfirmed}>Confirm starting zone</button>
    </div>
  ),
}));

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

it('tells the header and starting zones when scores, payments or distances are saved', async () => {
  const preBracket = { ...bracketEvent(true), status: 'pre-bracket', handicap_enabled: true };
  fetchMock
    .mockResolvedValueOnce(response(200, preBracket))
    .mockResolvedValueOnce(response(200, preBracket));
  render(<EventPage params={Promise.resolve({ eventId: EVENT_ID })} />);
  expect(await screen.findByText('Header saves 0')).toBeInTheDocument();
  expect(screen.getByText('Starting zones q=0 p=0 d=0')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save qualification' }));
  expect(screen.getByText('Header saves 1')).toBeInTheDocument();
  expect(screen.getByText('Starting zones q=1 p=0 d=0')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
  expect(screen.getByText('Starting zones q=1 p=1 d=0')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save distances' }));
  expect(screen.getByText('Starting zones q=1 p=1 d=1')).toBeInTheDocument();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
});

it('merges zone fields including distance_override after confirming so overlapping payment and roster edits are kept', async () => {
  const initialPlayers = [
    { id: 'ep-1', zone: 2, putt_distance_ft: 25, distance_override: true, payment_type: 'cash' },
    { id: 'ep-2', zone: 2, putt_distance_ft: 27, distance_override: false, payment_type: null },
  ];
  const staleRefreshPlayers = [
    { id: 'ep-1', zone: 3, putt_distance_ft: 33, distance_override: false, payment_type: 'cash' },
    { id: 'ep-2', zone: 2, putt_distance_ft: 27, distance_override: false, payment_type: null },
  ];
  let resolveConfirmRefresh!: (value: Response) => void;
  fetchMock
    .mockResolvedValueOnce(response(200, { ...bracketEvent(true), status: 'pre-bracket', players: initialPlayers }))
    .mockReturnValueOnce(new Promise<Response>((resolve) => { resolveConfirmRefresh = resolve; }));

  render(<EventPage params={Promise.resolve({ eventId: EVENT_ID })} />);
  expect(await screen.findByText('ep-1:z=2:ft=25:ovr=true:ex=false:pay=cash')).toBeInTheDocument();

  // Start the confirm refresh, then concurrently mark ep-2 paid and add ep-3 before it finishes.
  await userEvent.click(screen.getByRole('button', { name: 'Confirm starting zone' }));
  await userEvent.click(screen.getByRole('button', { name: 'Mark ep-2 paid and add ep-3' }));
  expect(screen.getByText('ep-2:z=2:ft=27:ovr=false:ex=false:pay=cash')).toBeInTheDocument();
  expect(screen.getByText('ep-3:z=2:ft=27:ovr=false:ex=false:pay=unpaid')).toBeInTheDocument();

  await act(async () => {
    resolveConfirmRefresh(response(200, { ...bracketEvent(true), status: 'pre-bracket', players: staleRefreshPlayers }));
  });

  // ep-1 gets its new zone, distance and cleared override; ep-2 stays paid and ep-3 stays in the roster.
  expect(screen.getByText('ep-1:z=3:ft=33:ovr=false:ex=false:pay=cash')).toBeInTheDocument();
  expect(screen.getByText('ep-2:z=2:ft=27:ovr=false:ex=false:pay=cash')).toBeInTheDocument();
  expect(screen.getByText('ep-3:z=2:ft=27:ovr=false:ex=false:pay=unpaid')).toBeInTheDocument();
});

it('still applies an older full load after a newer zone merge while keeping the newer zone fields', async () => {
  const initialPlayers = [
    { id: 'ep-1', zone: 2, putt_distance_ft: 25, distance_override: true, exclude_from_handicap: false, payment_type: 'cash' },
  ];
  let resolveFullLoad!: (value: Response) => void;
  let resolveZoneMerge!: (value: Response) => void;
  fetchMock
    .mockResolvedValueOnce(response(200, {
      ...bracketEvent(true), status: 'pre-bracket', qualification_distance_ft: 27, players: initialPlayers,
    }))
    .mockReturnValueOnce(new Promise<Response>((resolve) => { resolveFullLoad = resolve; }))
    .mockReturnValueOnce(new Promise<Response>((resolve) => { resolveZoneMerge = resolve; }));

  render(<EventPage params={Promise.resolve({ eventId: EVENT_ID })} />);
  expect(await screen.findByText('ep-1:z=2:ft=25:ovr=true:ex=false:pay=cash')).toBeInTheDocument();

  // Full refresh starts first (seq 2), then confirm zone merge starts (seq 3) and finishes first.
  await userEvent.click(screen.getByRole('button', { name: 'Refresh roster' }));
  await userEvent.click(screen.getByRole('button', { name: 'Confirm starting zone' }));

  await act(async () => {
    resolveZoneMerge(response(200, {
      ...bracketEvent(true),
      status: 'pre-bracket',
      qualification_distance_ft: 27,
      players: [{ id: 'ep-1', zone: 3, putt_distance_ft: 33, distance_override: false, exclude_from_handicap: false, payment_type: 'cash' }],
    }));
  });
  expect(screen.getByText('ep-1:z=3:ft=33:ovr=false:ex=false:pay=cash')).toBeInTheDocument();

  // Older full load lands afterwards with updated qualifying distance, exclude flag and a new player, but stale zone for ep-1.
  await act(async () => {
    resolveFullLoad(response(200, {
      ...bracketEvent(true),
      status: 'pre-bracket',
      qualification_distance_ft: 24,
      players: [
        { id: 'ep-1', zone: 2, putt_distance_ft: 25, distance_override: true, exclude_from_handicap: true, payment_type: 'cash' },
        { id: 'ep-2', zone: 1, putt_distance_ft: 21, distance_override: false, exclude_from_handicap: false, payment_type: 'electronic' },
      ],
    }));
  });

  // Full load's non-zone fields and new player are applied, while ep-1 keeps the newer zone merge fields.
  expect(screen.getByText('Qualifying dist 24')).toBeInTheDocument();
  expect(screen.getByText('ep-1:z=3:ft=33:ovr=false:ex=true:pay=cash')).toBeInTheDocument();
  expect(screen.getByText('ep-2:z=1:ft=21:ovr=false:ex=false:pay=electronic')).toBeInTheDocument();
});

it('ignores an older zone merge that resolves after a newer full refresh', async () => {
  const initialPlayers = [
    { id: 'ep-1', zone: 2, putt_distance_ft: 27, distance_override: false, exclude_from_handicap: false, payment_type: 'cash' },
  ];
  let resolveZoneMerge!: (value: Response) => void;
  let resolveFullLoad!: (value: Response) => void;
  fetchMock
    .mockResolvedValueOnce(response(200, { ...bracketEvent(true), status: 'pre-bracket', players: initialPlayers }))
    .mockReturnValueOnce(new Promise<Response>((resolve) => { resolveZoneMerge = resolve; }))
    .mockReturnValueOnce(new Promise<Response>((resolve) => { resolveFullLoad = resolve; }));

  render(<EventPage params={Promise.resolve({ eventId: EVENT_ID })} />);
  expect(await screen.findByText('ep-1:z=2:ft=27:ovr=false:ex=false:pay=cash')).toBeInTheDocument();

  // Zone merge starts first (seq 2), then full refresh starts (seq 3) and finishes first.
  await userEvent.click(screen.getByRole('button', { name: 'Confirm starting zone' }));
  await userEvent.click(screen.getByRole('button', { name: 'Refresh roster' }));

  await act(async () => {
    resolveFullLoad(response(200, {
      ...bracketEvent(true),
      status: 'pre-bracket',
      players: [{ id: 'ep-1', zone: 1, putt_distance_ft: 21, distance_override: false, exclude_from_handicap: false, payment_type: 'cash' }],
    }));
  });
  expect(screen.getByText('ep-1:z=1:ft=21:ovr=false:ex=false:pay=cash')).toBeInTheDocument();

  await act(async () => {
    resolveZoneMerge(response(200, {
      ...bracketEvent(true),
      status: 'pre-bracket',
      players: [{ id: 'ep-1', zone: 3, putt_distance_ft: 33, distance_override: false, exclude_from_handicap: false, payment_type: 'cash' }],
    }));
  });
  expect(screen.getByText('ep-1:z=1:ft=21:ovr=false:ex=false:pay=cash')).toBeInTheDocument();
});

it('applies the full event if a confirm refresh discovers the event status changed (e.g. bracket started)', async () => {
  fetchMock
    .mockResolvedValueOnce(response(200, { ...bracketEvent(true), status: 'pre-bracket' }))
    .mockResolvedValueOnce(response(200, bracketEvent(true)));

  render(<EventPage params={Promise.resolve({ eventId: EVENT_ID })} />);
  expect(await screen.findByRole('button', { name: 'Confirm starting zone' })).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Confirm starting zone' }));
  expect(await screen.findByText('Bracket admin')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Confirm starting zone' })).not.toBeInTheDocument();
});

it('does not render starting zones for non-admins in pre-bracket', async () => {
  fetchMock.mockResolvedValueOnce(response(200, { ...bracketEvent(false), status: 'pre-bracket' }));
  render(<EventPage params={Promise.resolve({ eventId: EVENT_ID })} />);
  expect(await screen.findByText('Header saves 0')).toBeInTheDocument();
  expect(screen.queryByText(/Starting zones/)).not.toBeInTheDocument();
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
