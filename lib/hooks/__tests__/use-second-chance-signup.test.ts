/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import type { SecondChanceSignup } from '@/lib/types/event';
import { SECOND_CHANCE_POLL_MS, useSecondChanceSignup } from '../use-second-chance-signup';

const signupOf = (name: string): SecondChanceSignup => ({
  pending: [name], signed_up: [], other_signups: 0, knocked_out: 1, entry_fee: null,
});
const ok = (name: string) => ({ ok: true, json: async () => ({ signup: signupOf(name) }) });
const fetchMock = jest.fn();
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

let visibility: DocumentVisibilityState;
const setVisibility = (next: DocumentVisibilityState) => act(async () => {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
});

beforeEach(() => {
  visibility = 'visible';
  jest.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  jest.useFakeTimers();
  fetchMock.mockReset();
  global.fetch = fetchMock;
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('useSecondChanceSignup', () => {
  it('keeps the last list through failed reads and recovers', async () => {
    fetchMock
      .mockResolvedValueOnce(ok('Blake'))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Too many requests' }) })
      .mockResolvedValueOnce(ok('Reese'));
    const { result } = renderHook(() => useSecondChanceSignup('event-1', true));

    await advance(0);
    expect(result.current.signup?.pending).toEqual(['Blake']);
    await advance(SECOND_CHANCE_POLL_MS);
    await advance(SECOND_CHANCE_POLL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.signup?.pending).toEqual(['Blake']);
    await advance(SECOND_CHANCE_POLL_MS);
    expect(result.current.signup?.pending).toEqual(['Reese']);
  });

  it('gives up on a read that hangs, so the next one can run', async () => {
    fetchMock.mockImplementationOnce(() => new Promise(() => {})).mockResolvedValueOnce(ok('Blake'));
    const { result } = renderHook(() => useSecondChanceSignup('event-1', true));

    await advance(SECOND_CHANCE_POLL_MS);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    expect(result.current.signup?.pending).toEqual(['Blake']);
  });

  it('drops a read queued behind an open one when disabled, and still reads when enabled again', async () => {
    fetchMock.mockImplementationOnce(() => new Promise(() => {})).mockImplementation(async () => ok('Blake'));
    const { result, rerender } = renderHook(({ on }) => useSecondChanceSignup('event-1', on), {
      initialProps: { on: true },
    });

    act(() => result.current.refresh());
    rerender({ on: false });
    await advance(SECOND_CHANCE_POLL_MS);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    rerender({ on: true });
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.signup?.pending).toEqual(['Blake']);
  });

  it('stops reading while disabled and after unmount', async () => {
    fetchMock.mockImplementation(async () => ok('Blake'));
    const { result, rerender, unmount } = renderHook(({ on }) => useSecondChanceSignup('event-1', on), {
      initialProps: { on: true },
    });
    await advance(0);

    rerender({ on: false });
    await advance(SECOND_CHANCE_POLL_MS * 2);
    expect(result.current.signup).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    rerender({ on: true });
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    unmount();
    await advance(SECOND_CHANCE_POLL_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('pauses while the tab is hidden and reads at once when shown again', async () => {
    fetchMock.mockImplementation(async () => ok('Blake'));
    const { result } = renderHook(() => useSecondChanceSignup('event-1', true));
    await advance(0);

    await setVisibility('hidden');
    await advance(SECOND_CHANCE_POLL_MS * 3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.signup?.pending).toEqual(['Blake']);

    await setVisibility('visible');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(SECOND_CHANCE_POLL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not read when shown again while disabled or after unmount', async () => {
    fetchMock.mockImplementation(async () => ok('Blake'));
    const { rerender, unmount } = renderHook(({ on }) => useSecondChanceSignup('event-1', on), {
      initialProps: { on: false },
    });
    await setVisibility('hidden');
    await setVisibility('visible');
    expect(fetchMock).not.toHaveBeenCalled();

    rerender({ on: true });
    await advance(0);
    rerender({ on: false });
    await setVisibility('visible');
    unmount();
    await setVisibility('visible');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
