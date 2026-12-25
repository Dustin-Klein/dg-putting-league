/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import type { EventStatus } from '@/lib/types/event';
import type { LaneBoard } from '@/lib/types/lane-board';
import { BRACKET_VIEW_KEY, LANE_BOARD_POLL_MS, useLaneBoard } from '../use-lane-board';
import { REFRESH_COALESCE_MS } from '../use-coalesced-refresh';

interface FakeChannel {
  name: string;
  removed: boolean;
  changes: { filter: string; table: string; fire: () => void }[];
  setStatus: (status: string) => void;
  on: (type: string, change: { filter: string; table: string }, fire: () => void) => FakeChannel;
  subscribe: (callback: (status: string) => void) => FakeChannel;
}
const mockChannels: FakeChannel[] = [];
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    channel: (name: string) => {
      const channel: FakeChannel = {
        name,
        removed: false,
        changes: [],
        setStatus: () => {},
        on: (_, { filter, table }, fire) => { channel.changes.push({ filter, table, fire }); return channel; },
        subscribe: (callback) => { channel.setStatus = callback; return channel; },
      };
      mockChannels.push(channel);
      return channel;
    },
    removeChannel: (channel: FakeChannel) => { channel.removed = true; },
  }),
}));

const lane = { id: 'lane-1', label: 'Lane 1', maintenance: false, lent: null, match: null };
const boardOf = (extra: Partial<LaneBoard> = {}): LaneBoard => ({
  title: 'League', event: 'main', event_status: 'bracket', partner_event_id: null, lanes: [lane], on_deck: [], ...extra,
});
const ok = (board: LaneBoard) => ({ ok: true, status: 200, json: async () => board });
const fetchMock = jest.fn();
const bracket = { request: jest.fn(), refresh: jest.fn(), invalidate: jest.fn() };
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

let visibility: DocumentVisibilityState;
const setVisibility = (next: DocumentVisibilityState) => act(async () => {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
});

function open(status: EventStatus | undefined = 'bracket') {
  return renderHook(({ status }) => useLaneBoard('event-1', status, bracket), {
    initialProps: { status } as { status: EventStatus | undefined },
  });
}
async function openLanes(status: EventStatus = 'bracket') {
  sessionStorage.setItem(BRACKET_VIEW_KEY, 'lanes');
  const hook = open(status);
  await advance(0);
  return hook;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockChannels.length = 0;
  sessionStorage.clear();
  visibility = 'visible';
  jest.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  fetchMock.mockReset().mockImplementation(async () => ok(boardOf()));
  global.fetch = fetchMock;
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('useLaneBoard', () => {
  it('starts on the bracket without reading the board, then remembers Lanes', async () => {
    const { result } = open();
    await advance(LANE_BOARD_POLL_MS * 2);
    expect(result.current).toMatchObject({ view: 'bracket', available: true });
    expect(fetchMock).not.toHaveBeenCalled();

    act(() => result.current.setView('lanes'));
    await advance(0);
    expect(result.current).toMatchObject({ view: 'lanes', board: boardOf(), isRefreshing: false });
    expect(sessionStorage.getItem(BRACKET_VIEW_KEY)).toBe('lanes');
  });

  it('refetches only the view that is showing, and the bracket once on switching back', async () => {
    const { result } = await openLanes();
    const { onChange } = result.current;
    act(() => onChange());
    await advance(REFRESH_COALESCE_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bracket.request).not.toHaveBeenCalled();
    expect(bracket.refresh).not.toHaveBeenCalled();

    act(() => result.current.setView('bracket'));
    expect(bracket.refresh).toHaveBeenCalledTimes(1);
    // A new function would resubscribe the page's channel.
    expect(result.current.onChange).toBe(onChange);
    act(() => onChange());
    await advance(LANE_BOARD_POLL_MS);
    expect(bracket.request).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('subscribes to the partner when one appears and stops when it goes', async () => {
    await openLanes();
    expect(mockChannels).toHaveLength(0);

    fetchMock.mockImplementation(async () => ok(boardOf({ partner_event_id: 'event-2' })));
    await advance(LANE_BOARD_POLL_MS);
    expect(mockChannels).toHaveLength(1);
    const [channel] = mockChannels;
    expect(channel.changes.map(({ table, filter }) => [table, filter])).toEqual([
      ['bracket_match', 'event_id=eq.event-2'],
      ['lanes', 'event_id=eq.event-2'],
    ]);

    act(() => channel.setStatus('SUBSCRIBED'));
    await advance(REFRESH_COALESCE_MS);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    act(() => channel.changes[0].fire());
    await advance(REFRESH_COALESCE_MS);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(mockChannels).toHaveLength(1);

    fetchMock.mockImplementation(async () => ok(boardOf()));
    await advance(LANE_BOARD_POLL_MS);
    expect(channel.removed).toBe(true);
  });

  it('stops listening to the partner in Bracket', async () => {
    fetchMock.mockImplementation(async () => ok(boardOf({ partner_event_id: 'event-2' })));
    const { result } = await openLanes();
    act(() => result.current.setView('bracket'));
    expect(mockChannels[0].removed).toBe(true);
  });

  it('pauses the poll while the tab is hidden and reads at once when shown again', async () => {
    await openLanes();
    await setVisibility('hidden');
    await advance(LANE_BOARD_POLL_MS * 3);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await setVisibility('visible');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the last board through a failed read, and gives up on one that hangs', async () => {
    const { result } = await openLanes();
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await advance(LANE_BOARD_POLL_MS);
    expect(result.current).toMatchObject({ failed: true, board: boardOf() });

    fetchMock.mockImplementationOnce(() => new Promise(() => {}));
    await advance(LANE_BOARD_POLL_MS);
    fetchMock.mockImplementation(async () => ok(boardOf({ title: 'Renamed' })));
    await advance(LANE_BOARD_POLL_MS);
    expect(result.current).toMatchObject({ failed: false, isRefreshing: false, board: { title: 'Renamed' } });
  });

  it('retries a failed first read', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
    const { result } = await openLanes();
    expect(result.current).toMatchObject({ failed: true, board: null });

    act(() => result.current.refresh());
    await advance(0);
    expect(result.current).toMatchObject({ failed: false, board: boardOf() });
  });

  it('refetches the bracket when the board is gone', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404 });
    await openLanes();
    expect(bracket.refresh).toHaveBeenCalledTimes(1);
  });

  it('returns to the bracket when the event completes with nothing else playing', async () => {
    const { result, rerender } = await openLanes();
    fetchMock.mockImplementation(async () => ok(boardOf({ event_status: 'completed', lanes: [] })));
    await advance(LANE_BOARD_POLL_MS);
    expect(bracket.refresh).toHaveBeenCalledTimes(1);

    rerender({ status: 'completed' });
    expect(result.current).toMatchObject({ view: 'bracket', available: false });
    await advance(LANE_BOARD_POLL_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stays on Lanes when the event completes while its partner plays', async () => {
    const { result, rerender } = await openLanes();
    fetchMock.mockImplementation(async () => ok(boardOf({ event_status: 'completed', partner_event_id: 'event-2' })));
    await advance(LANE_BOARD_POLL_MS);
    rerender({ status: 'completed' });
    expect(result.current).toMatchObject({ view: 'lanes', available: true });
    expect(mockChannels[0].removed).toBe(false);
  });

  it('reads the board of a completed event once, and offers Lanes only if it has any', async () => {
    fetchMock.mockImplementation(async () => ok(boardOf({ event_status: 'completed', lanes: [] })));
    const { result, unmount } = open('completed');
    await advance(LANE_BOARD_POLL_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.available).toBe(false);
    unmount();

    fetchMock.mockImplementation(async () => ok(boardOf({ event_status: 'completed' })));
    const second = open('completed');
    await advance(LANE_BOARD_POLL_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(second.result.current).toMatchObject({ view: 'bracket', available: true });
  });

  it('retries the board of a completed event until one read succeeds', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockImplementation(async () => ok(boardOf({ event_status: 'completed' })));
    const { result } = open('completed');
    await advance(0);
    await advance(LANE_BOARD_POLL_MS);
    expect(result.current.available).toBe(false);
    await advance(LANE_BOARD_POLL_MS);
    expect(result.current).toMatchObject({ view: 'bracket', available: true });
    await advance(LANE_BOARD_POLL_MS * 3);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
