import { act, fireEvent, render, screen } from '@testing-library/react';
import type { LaneBoard } from '@/lib/types/lane-board';
import PublicBracketPage from '@/app/event/[eventId]/bracket/page';
import AdminBracketPage from '../page';

const mockChanges: (() => void)[] = [];
let mockSession: object | null = null;
jest.mock('next/navigation', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('@/lib/supabase/client', () => {
  const channel = {
    on: (_: string, __: object, fire: () => void) => { mockChanges.push(fire); return channel; },
    subscribe: () => channel,
    unsubscribe: jest.fn(),
  };
  const auth = {
    onAuthStateChange: (changed: (event: string, session: object | null) => void) => {
      changed('INITIAL_SESSION', mockSession);
      return { data: { subscription: { unsubscribe: jest.fn() } } };
    },
  };
  return { createClient: () => ({ channel: () => channel, removeChannel: jest.fn(), auth }) };
});

const bracket = {
  bracket: {
    stage: { id: 1, name: 'Main stage', type: 'double_elimination' }, groups: [], rounds: [], matches: [], participants: [],
  },
  teams: [], participantTeamMap: {}, lanes: [], laneMap: {}, eventStatus: 'bracket',
};
const board: LaneBoard = {
  title: 'League', event: 'main', event_status: 'bracket', partner_event_id: null, on_deck: [],
  lanes: [{ id: 'lane-1', label: 'Lane 1', maintenance: false, lent: null, match: null }],
};
const fetchMock = jest.fn();
const ok = (url: string) => ({ ok: true, status: 200, json: async () => (url.endsWith('/lane-board') ? board : bracket) });
const notFound = { ok: false, status: 404, json: async () => ({ error: 'Not found' }) };
const reads = (path: string) => fetchMock.mock.calls.filter(([url]) => url.endsWith(path)).length;
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const button = (name: string) => screen.queryByRole('button', { name });

beforeEach(() => {
  jest.useFakeTimers();
  sessionStorage.clear();
  mockChanges.length = 0;
  mockSession = null;
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  global.IntersectionObserver = class { observe() {} disconnect() {} } as unknown as typeof IntersectionObserver;
  window.matchMedia = jest.fn().mockImplementation(() => ({
    matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn(),
  }));
  fetchMock.mockReset().mockImplementation(async (url: string) => ok(url));
  global.fetch = fetchMock;
});
afterEach(() => jest.useRealTimers());

it.each([
  ['admin', AdminBracketPage, 1],
  ['public', PublicBracketPage, 0],
])('reads the partner code on the %s page only to present Lanes', async (_, Page, expected) => {
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true, status: 200,
    json: async () => {
      if (url.endsWith('/partner-access-code')) return { access_code: 'sc42xy' };
      if (url.endsWith('/lane-board')) return { ...board, partner_event_id: 'event-2' };
      return { ...bracket, accessCode: 'rvr8ab' };
    },
  }));
  render(<Page params={Promise.resolve({ eventId: 'event-1' })} />);
  await advance(0);
  fireEvent.click(button('Lanes')!);
  await advance(0);
  expect(reads('/partner-access-code')).toBe(0);

  fireEvent.click(button('Present on TV')!);
  await advance(0);
  expect(reads('/partner-access-code')).toBe(expected);
  for (const code of ['rvr8ab', 'sc42xy']) expect(screen.queryAllByText(code)).toHaveLength(expected);
});

it.each([
  ['admin', AdminBracketPage, 0],
  ['public', PublicBracketPage, 1],
])('marks the lane of the linked player on the %s page, never on the TV', async (_, Page, expected) => {
  mockSession = { user: { id: 'user-1' }, access_token: 'token' };
  const side = (id: string) => ({ score: 0, players: [{ id: `entry-${id}`, player_id: id, name: id }] });
  const match = {
    id: 1, event: 'main', status: 'called', round_name: 'Round 1', regulation_frames: 3, frames: [], sides: [side('me'), side('them')],
  };
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true, status: 200,
    json: async () => {
      if (url === '/api/me/player') return { claim: { player: { id: 'me' } } };
      if (url.endsWith('/lane-board')) return { ...board, lanes: [{ ...board.lanes[0], match }] };
      return bracket;
    },
  }));
  render(<Page params={Promise.resolve({ eventId: 'event-1' })} />);
  await advance(0);
  fireEvent.click(button('Lanes')!);
  await advance(0);
  // The lane button and the name.
  expect(screen.queryAllByText('You')).toHaveLength(2 * expected);
  fireEvent.click(button('Refresh')!);
  await advance(0);
  expect(reads('/api/me/player')).toBe(2 * expected);

  fireEvent.click(button('Present on TV')!);
  await advance(0);
  expect(screen.getByText('Head to lane 1')).toBeInTheDocument();
  expect(screen.queryByText('You')).not.toBeInTheDocument();
});

describe.each([
  ['admin', AdminBracketPage],
  ['public', PublicBracketPage],
])('Lanes view on the %s bracket page', (_, Page) => {
  const openPage = async () => {
    const view = render(<Page params={Promise.resolve({ eventId: 'event-1' })} />);
    await advance(0);
    return view;
  };

  it('opens on the bracket, and on Lanes after choosing it and reloading', async () => {
    const { unmount } = await openPage();
    expect(button('Bracket')).toHaveAttribute('aria-pressed', 'true');
    expect(reads('/lane-board')).toBe(0);
    fireEvent.click(button('Lanes')!);
    unmount();

    await openPage();
    expect(button('Lanes')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Lane 1' })).toBeInTheDocument();
    for (const name of ['Zoom in', 'Hide finished']) expect(button(name)).not.toBeInTheDocument();
  });

  it('sends realtime changes and Refresh to the view that is showing', async () => {
    await openPage();
    fireEvent.click(button('Lanes')!);
    await advance(0);
    expect([reads('/bracket'), reads('/lane-board')]).toEqual([1, 1]);

    act(() => mockChanges.forEach((fire) => fire()));
    await advance(1000);
    fireEvent.click(button('Refresh')!);
    await advance(0);
    expect([reads('/bracket'), reads('/lane-board')]).toEqual([1, 3]);

    fireEvent.click(button('Bracket')!);
    await advance(0);
    expect([reads('/bracket'), reads('/lane-board')]).toEqual([2, 3]);
    act(() => mockChanges.forEach((fire) => fire()));
    await advance(1000);
    expect([reads('/bracket'), reads('/lane-board')]).toEqual([3, 3]);
  });

  it('presents the view that is showing, and switches views while presenting', async () => {
    await openPage();
    fireEvent.click(button('Lanes')!);
    await advance(0);
    fireEvent.click(button('Present on TV')!);
    expect(screen.getByRole('heading', { name: 'League' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Lane 1' })).toBeInTheDocument();
    expect(button('Auto-fit') ?? button('Manual')).not.toBeInTheDocument();
    act(() => mockChanges.forEach((fire) => fire()));
    await advance(1000);
    fireEvent.click(button('Refresh')!);
    await advance(0);
    expect([reads('/bracket'), reads('/lane-board')]).toEqual([1, 3]);

    fireEvent.click(button('Bracket')!);
    await advance(100);
    expect(screen.queryByRole('heading', { name: 'Lane 1' })).not.toBeInTheDocument();
    expect(button('Manual')).toBeInTheDocument();

    fireEvent.click(button('Lanes')!);
    await advance(0);
    expect(screen.getByRole('heading', { name: 'Lane 1' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(button('Present on TV')).toBeInTheDocument();
    expect(button('Lanes')).toHaveAttribute('aria-pressed', 'true');
  });

  it('presents the bracket once the event completes with no other lanes in play', async () => {
    await openPage();
    fireEvent.click(button('Lanes')!);
    await advance(0);
    fireEvent.click(button('Present on TV')!);

    fetchMock.mockImplementation(async (url: string) => ({
      ok: true, status: 200,
      json: async () => url.endsWith('/lane-board')
        ? { ...board, event_status: 'completed', lanes: [] }
        : { ...bracket, eventStatus: 'completed' },
    }));
    act(() => mockChanges.forEach((fire) => fire()));
    await advance(1000);
    await advance(100);
    expect(button('Manual')).toBeInTheDocument();
    expect(button('Lanes')).not.toBeInTheDocument();
  });

  it('closes an open match on the first Escape and leaves the TV view on the second', async () => {
    const match = {
      id: 1, stage_id: 1, group_id: 1, round_id: 1, number: 1, child_count: 0, status: 4,
      opponent1: { id: 1, score: 48, result: 'win' }, opponent2: { id: 2, score: 45, result: 'loss' },
    };
    const played = {
      ...bracket,
      bracket: {
        ...bracket.bracket, matches: [match],
        groups: [{ id: 1, stage_id: 1, number: 1 }], rounds: [{ id: 1, stage_id: 1, group_id: 1, number: 1 }],
      },
    };
    const details = { ...match, bracket_frame_count: 5, frames: [], team_one: null, team_two: null };
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true, status: 200, json: async () => (url.endsWith('/bracket') ? played : details),
    }));
    await openPage();
    fireEvent.click(button('Present on TV')!);
    await advance(100);
    fireEvent.click(screen.getByText('48'));
    await advance(0);

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await advance(0);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button('Exit (Esc)')).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(button('Exit (Esc)')).not.toBeInTheDocument();
    expect(button('Present on TV')).toBeInTheDocument();
  });

  it('returns to Lanes by itself when the bracket goes away and the event restarts', async () => {
    await openPage();
    fireEvent.click(button('Lanes')!);
    await advance(0);

    fetchMock.mockImplementation(async () => notFound);
    act(() => mockChanges.forEach((fire) => fire()));
    await advance(1000);
    expect(screen.getByText(/Bracket not found/)).toBeInTheDocument();

    fetchMock.mockImplementation(async (url: string) => ok(url));
    act(() => mockChanges.forEach((fire) => fire()));
    await advance(1000);
    expect(button('Lanes')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Lane 1' })).toBeInTheDocument();
  });

  it('recovers when a bracket read still open on choosing Lanes fails', async () => {
    await openPage();
    let fail!: (error: Error) => void;
    fetchMock.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    fireEvent.click(button('Refresh')!);
    fireEvent.click(button('Lanes')!);
    await advance(0);
    // Still offline for the read that follows the failure, so only a later change can recover.
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await act(async () => fail(new TypeError('offline')));
    await advance(0);
    expect(screen.getByText('offline')).toBeInTheDocument();

    act(() => mockChanges.forEach((fire) => fire()));
    await advance(1000);
    expect(button('Lanes')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Lane 1' })).toBeInTheDocument();
  });
});
