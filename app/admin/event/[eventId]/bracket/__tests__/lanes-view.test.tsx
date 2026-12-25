import { act, fireEvent, render, screen } from '@testing-library/react';
import type { LaneBoard } from '@/lib/types/lane-board';
import PublicBracketPage from '@/app/event/[eventId]/bracket/page';
import AdminBracketPage from '../page';

const mockChanges: (() => void)[] = [];
jest.mock('next/navigation', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('@/lib/supabase/client', () => {
  const channel = {
    on: (_: string, __: object, fire: () => void) => { mockChanges.push(fire); return channel; },
    subscribe: () => channel,
  };
  return { createClient: () => ({ channel: () => channel, removeChannel: jest.fn() }) };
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
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = jest.fn().mockImplementation(() => ({
    matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn(),
  }));
  fetchMock.mockReset().mockImplementation(async (url: string) => ok(url));
  global.fetch = fetchMock;
});
afterEach(() => jest.useRealTimers());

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
    for (const name of ['Zoom in', 'Hide finished', 'Present on TV']) expect(button(name)).not.toBeInTheDocument();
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
