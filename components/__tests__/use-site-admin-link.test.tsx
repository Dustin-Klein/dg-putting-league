import { act, renderHook, waitFor } from '@testing-library/react';
import { useSiteAdminLink } from '../use-site-admin-link';

type Pending = { resolve: (isSiteAdmin: boolean) => void; signal: AbortSignal };

const mockFetch = jest.fn();
let pending: Pending[] = [];

function deferredFetch(_url: string, init: RequestInit) {
  return new Promise((resolve, reject) => {
    const signal = init.signal as AbortSignal;
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    pending.push({
      signal,
      resolve: (isSiteAdmin) =>
        resolve({ ok: true, json: async () => ({ isSiteAdmin, aal2: true }) }),
    });
  });
}

async function settle(index: number, isSiteAdmin: boolean) {
  await act(async () => {
    pending[index].resolve(isSiteAdmin);
  });
}

describe('useSiteAdminLink', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    pending = [];
    mockFetch.mockImplementation(deferredFetch);
    global.fetch = mockFetch;
  });

  it('does not fetch for anonymous visitors', () => {
    const { result } = renderHook(() => useSiteAdminLink(undefined));
    renderHook(() => useSiteAdminLink(null));

    expect(result.current).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('shares one in-flight request between concurrent callers for the same user', async () => {
    const desktop = renderHook(() => useSiteAdminLink('user-a'));
    const mobile = renderHook(() => useSiteAdminLink('user-a'));

    expect(mockFetch).toHaveBeenCalledTimes(1);
    await settle(0, true);

    expect(desktop.result.current).toBe(true);
    expect(mobile.result.current).toBe(true);
    desktop.unmount();
    mobile.unmount();
  });

  it('does not cache the answer once the request settles', async () => {
    const first = renderHook(() => useSiteAdminLink('user-a'));
    await settle(0, true);
    first.unmount();

    const second = renderHook(() => useSiteAdminLink('user-a'));
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(second.result.current).toBe(false);
    await settle(1, false);
    expect(second.result.current).toBe(false);
    second.unmount();
  });

  it('keeps the shared request alive while another caller is still mounted', async () => {
    const desktop = renderHook(() => useSiteAdminLink('user-a'));
    const mobile = renderHook(() => useSiteAdminLink('user-a'));

    desktop.unmount();
    expect(pending[0].signal.aborted).toBe(false);
    await settle(0, true);

    expect(mobile.result.current).toBe(true);
    mobile.unmount();
  });

  it('aborts the request when the last caller unmounts', () => {
    const desktop = renderHook(() => useSiteAdminLink('user-a'));
    const mobile = renderHook(() => useSiteAdminLink('user-a'));

    desktop.unmount();
    mobile.unmount();

    expect(pending[0].signal.aborted).toBe(true);
  });

  it('hides the link on sign-out and re-checks after switching users', async () => {
    const { result, rerender, unmount } = renderHook(
      ({ userId }: { userId: string | null }) => useSiteAdminLink(userId),
      { initialProps: { userId: 'user-a' as string | null } },
    );
    await settle(0, true);
    expect(result.current).toBe(true);

    rerender({ userId: null });
    expect(result.current).toBe(false);

    rerender({ userId: 'user-b' });
    expect(result.current).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    await settle(1, false);
    expect(result.current).toBe(false);
    unmount();
  });

  it('ignores a stale answer for the previous user', async () => {
    const { result, rerender, unmount } = renderHook(
      ({ userId }: { userId: string }) => useSiteAdminLink(userId),
      { initialProps: { userId: 'user-a' } },
    );

    rerender({ userId: 'user-b' });
    expect(pending[0].signal.aborted).toBe(true);
    await settle(1, false);
    await waitFor(() => expect(result.current).toBe(false));
    unmount();
  });
});
