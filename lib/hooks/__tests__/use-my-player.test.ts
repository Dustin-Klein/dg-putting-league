/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import { MY_PLAYER_TIMEOUT_MS, useMyPlayer } from '../use-my-player';

let mockListener: (event: string, session: unknown) => void;
const mockUnsubscribe = jest.fn();
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (listener: typeof mockListener) => {
        mockListener = listener;
        return { data: { subscription: { unsubscribe: mockUnsubscribe } } };
      },
    },
  }),
}));

const SAM = { id: 'p1', player_number: 184, full_name: 'Sam Chains' };
const ALEX = { id: 'p2', player_number: 185, full_name: 'Alex Putter' };
type Player = typeof SAM;

const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, type: 'basic', json: async () => body });
const linked = (player: Player) =>
  reply({ claim: { id: 'c1', claimedAt: '2026-12-19T00:00:00Z', player }, claimed: null, report: null });
const NOT_LINKED = reply({ claim: null, claimed: null, report: null });
const UNAUTHORIZED = reply({ error: 'Unauthorized' }, 401);
const REDIRECT = { ok: false, status: 0, type: 'opaqueredirect', json: async () => { throw new Error('empty'); } };

const fetchMock = jest.fn();
const realFetch = global.fetch;
const signalOf = (call: number): AbortSignal => fetchMock.mock.calls[call][1].signal;

/** Leaves the next request open until answered or, like a real fetch, aborted. */
function hold() {
  let answer!: (value: unknown) => void;
  fetchMock.mockImplementationOnce((_url, { signal }: { signal: AbortSignal }) => new Promise((resolve, reject) => {
    answer = resolve;
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  }));
  return (value: unknown) => act(async () => answer(value));
}
const auth = (id: string | null, { anonymous = false, token = `${id}-token`, event = 'SIGNED_IN' } = {}) =>
  act(async () => mockListener(event, id && { access_token: token, user: { id, is_anonymous: anonymous } }));

let visibility: DocumentVisibilityState;
const setVisibility = (next: DocumentVisibilityState) => act(async () => {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
});

const open = () => renderHook(() => useMyPlayer());
async function openLinked() {
  fetchMock.mockResolvedValueOnce(linked(SAM));
  const hook = open();
  await auth('u1');
  expect(hook.result.current).toMatchObject({ player: SAM, loading: false });
  return hook;
}
const refresh = (hook: ReturnType<typeof open>) => act(async () => hook.result.current.refresh());

beforeEach(() => {
  jest.useFakeTimers();
  mockUnsubscribe.mockClear();
  visibility = 'visible';
  jest.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  fetchMock.mockReset();
  global.fetch = fetchMock;
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});
afterAll(() => {
  global.fetch = realFetch;
});

describe('useMyPlayer', () => {
  it.each([
    ['signed out', null, false],
    ['anonymous', 'guest', true],
  ])('makes no request when %s', async (_name, id, anonymous) => {
    const hook = open();
    await auth(id, { anonymous, event: 'INITIAL_SESSION' });
    await refresh(hook);
    await setVisibility('visible');
    expect(hook.result.current).toMatchObject({ player: null, loading: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps loading without a request while auth stalls', async () => {
    const hook = open();
    await refresh(hook);
    await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
    expect(hook.result.current).toMatchObject({ player: null, loading: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns the linked player', async () => {
    const answer = hold();
    const hook = open();
    await auth('u1');
    expect(hook.result.current).toMatchObject({ player: null, loading: true });
    await answer(linked(SAM));
    expect(hook.result.current).toMatchObject({ player: SAM, loading: false });
    expect(fetchMock.mock.calls).toEqual([
      ['/api/me/player', expect.objectContaining({ cache: 'no-store', redirect: 'manual' })],
    ]);
  });

  it.each([
    ['no link', NOT_LINKED],
    ['only a report', reply({ claim: null, claimed: null, report: { id: 'r1', status: 'open', player: SAM } })],
    ['a failed first read', reply({ error: 'Oops' }, 500)],
  ])('returns no player with %s', async (_name, response) => {
    fetchMock.mockResolvedValueOnce(response);
    const hook = open();
    await auth('u1');
    expect(hook.result.current).toMatchObject({ player: null, loading: false });
  });

  it('gives up on a stalled request, so a refresh can still succeed', async () => {
    hold();
    const hook = open();
    await auth('u1');
    await act(async () => { await jest.advanceTimersByTimeAsync(MY_PLAYER_TIMEOUT_MS - 1); });
    expect(hook.result.current.loading).toBe(true);
    await act(async () => { await jest.advanceTimersByTimeAsync(1); });
    expect(hook.result.current).toMatchObject({ player: null, loading: false });

    fetchMock.mockResolvedValueOnce(linked(SAM));
    await refresh(hook);
    expect(hook.result.current).toMatchObject({ player: SAM, loading: false });
  });

  it('follows an unlink and a relink on one account', async () => {
    const hook = await openLinked();
    const answer = hold();
    await refresh(hook);
    expect(hook.result.current).toMatchObject({ player: SAM, loading: true });
    await answer(NOT_LINKED);
    expect(hook.result.current).toMatchObject({ player: null, loading: false });
    fetchMock.mockResolvedValueOnce(linked(ALEX));
    await refresh(hook);
    expect(hook.result.current).toMatchObject({ player: ALEX, loading: false });
  });

  it('reloads when the page returns to the foreground, but not when it is hidden', async () => {
    const hook = await openLinked();
    await setVisibility('hidden');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(linked(ALEX));
    await setVisibility('visible');
    expect(hook.result.current.player).toEqual(ALEX);
  });

  it('does not reload when the token is refreshed', async () => {
    const hook = await openLinked();
    await auth('u1', { token: 'new', event: 'TOKEN_REFRESHED' });
    expect(hook.result.current).toMatchObject({ player: SAM, loading: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the player after a network error, a 429 or a stalled reload', async () => {
    const hook = await openLinked();
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await refresh(hook);
    expect(hook.result.current).toMatchObject({ player: SAM, loading: false });
    fetchMock.mockResolvedValueOnce(reply({ error: 'Too many requests' }, 429));
    await refresh(hook);
    expect(hook.result.current).toMatchObject({ player: SAM, loading: false });
    hold();
    await refresh(hook);
    await act(async () => { await jest.advanceTimersByTimeAsync(MY_PLAYER_TIMEOUT_MS); });
    expect(hook.result.current).toMatchObject({ player: SAM, loading: false });
  });

  it.each([['a 401', UNAUTHORIZED], ['a redirect', REDIRECT]])(
    'clears the player on %s and reads again once the token is replaced', async (_name, response) => {
      const hook = await openLinked();
      fetchMock.mockResolvedValueOnce(response);
      await refresh(hook);
      expect(hook.result.current).toMatchObject({ player: null, loading: false });
      await auth('u1');
      expect(fetchMock).toHaveBeenCalledTimes(2);

      fetchMock.mockResolvedValueOnce(response);
      await refresh(hook);
      fetchMock.mockResolvedValueOnce(linked(SAM));
      await auth('u1', { token: 'new', event: 'TOKEN_REFRESHED' });
      expect(hook.result.current).toMatchObject({ player: SAM, loading: false });
    });

  it('ignores a 401 for a token replaced during the request', async () => {
    const hook = await openLinked();
    const answer = hold();
    await refresh(hook);
    await auth('u1', { token: 'new', event: 'TOKEN_REFRESHED' });
    fetchMock.mockResolvedValueOnce(linked(SAM));
    await answer(UNAUTHORIZED);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(hook.result.current).toMatchObject({ player: SAM, loading: false });
  });

  it('clears the player on sign-out and does not bring it back on the next sign-in', async () => {
    const hook = await openLinked();
    await auth(null, { event: 'SIGNED_OUT' });
    expect(hook.result.current).toMatchObject({ player: null, loading: false });
    hold();
    await auth('u1');
    expect(hook.result.current).toMatchObject({ player: null, loading: true });
  });

  it('drops the answer for an earlier account', async () => {
    const answerFirst = hold();
    const hook = open();
    await auth('u1');
    const answerSecond = hold();
    await auth('u2');
    expect(signalOf(0).aborted).toBe(true);
    await answerFirst(linked(SAM));
    expect(hook.result.current).toMatchObject({ player: null, loading: true });
    await answerSecond(linked(ALEX));
    expect(hook.result.current).toMatchObject({ player: ALEX, loading: false });
  });

  it('turns several refreshes at once into one follow-up read', async () => {
    const hook = await openLinked();
    const answer = hold();
    await act(async () => {
      for (let i = 0; i < 4; i++) hook.result.current.refresh();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockResolvedValueOnce(linked(ALEX));
    await answer(linked(SAM));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(hook.result.current).toMatchObject({ player: ALEX, loading: false });
  });

  it('stops listening and aborts its request on unmount', async () => {
    hold();
    const hook = open();
    await auth('u1');
    hook.unmount();
    expect(signalOf(0).aborted).toBe(true);
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
    await setVisibility('visible');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
