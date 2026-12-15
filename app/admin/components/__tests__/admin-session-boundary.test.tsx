import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { AdminSessionBoundary, type AdminSessionIdentity } from '../admin-session-boundary';

const mockRouter = { replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
let mockListener: ((event: string, session: unknown) => void) | null = null;
const mockGetSession = jest.fn();
const mockUnsubscribe = jest.fn();
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (listener: (event: string, session: unknown) => void) => {
        mockListener = listener;
        return { data: { subscription: { unsubscribe: mockUnsubscribe } } };
      },
      getSession: mockGetSession,
    },
  }),
}));

const ME: AdminSessionIdentity = { userId: 'me', sessionId: 's1' };

function session(userId: string, sessionId: string) {
  return { user: { id: userId }, access_token: `h.${btoa(JSON.stringify({ sub: userId, session_id: sessionId }))}.sig` };
}

function stored(value: unknown) {
  return { data: { session: value }, error: null };
}

let mounts = 0;
function Privileged() {
  useEffect(() => {
    mounts += 1;
  }, []);
  return <p>League roster</p>;
}

function boundary(identity: AdminSessionIdentity | null) {
  return (
    <AdminSessionBoundary identity={identity}>
      <Privileged />
    </AdminSessionBoundary>
  );
}

const emit = (event: string, value: unknown) => act(() => mockListener?.(event, value));
const shown = () => screen.queryByText('League roster') !== null;

function renderReady(identity = ME) {
  const view = render(boundary(identity));
  emit('INITIAL_SESSION', session(identity.userId, identity.sessionId));
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockListener = null;
  mounts = 0;
});

it('waits for a session check on a client-side mount and ignores token refreshes', () => {
  render(boundary(ME));
  expect(shown()).toBe(false);

  emit('INITIAL_SESSION', session('me', 's1'));
  emit('TOKEN_REFRESHED', session('me', 's1'));
  expect(shown()).toBe(true);
  expect(mounts).toBe(1);
  expect(mockRouter.refresh).not.toHaveBeenCalled();
});

it('unmounts content when another account signs in, then shows fresh server data', () => {
  const { rerender } = renderReady();

  emit('SIGNED_IN', session('other', 's9'));
  expect(shown()).toBe(false);
  expect(screen.getByRole('status')).toHaveTextContent('Your sign-in changed');
  expect(mockRouter.refresh).toHaveBeenCalledTimes(1);

  rerender(boundary({ userId: 'other', sessionId: 's9' }));
  expect(shown()).toBe(true);
  expect(mounts).toBe(2);
});

it('treats a same-user fresh sign-in (e.g. password only) as a new session', () => {
  renderReady();
  emit('SIGNED_IN', session('me', 's2'));
  expect(shown()).toBe(false);
  expect(mockRouter.refresh).toHaveBeenCalledTimes(1);
});

it('does not loop when the refreshed server render still has the old session', async () => {
  const { rerender } = renderReady();
  emit('SIGNED_IN', session('other', 's9'));
  rerender(boundary({ ...ME }));
  mockGetSession.mockResolvedValue(stored(session('other', 's9')));
  const restore = new Event('pageshow');
  Object.defineProperty(restore, 'persisted', { value: true });
  await act(async () => {
    window.dispatchEvent(restore);
  });
  expect(shown()).toBe(false);
  expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  expect(mockRouter.refresh).toHaveBeenCalledTimes(1);
});

it('refreshes again when accounts are switched back and forth', () => {
  const { rerender } = renderReady();
  emit('SIGNED_IN', session('other', 's9'));
  rerender(boundary({ userId: 'other', sessionId: 's9' }));
  emit('SIGNED_IN', session('me', 's1'));
  rerender(boundary(ME));
  expect(shown()).toBe(true);
  emit('SIGNED_IN', session('other', 's9'));
  expect(shown()).toBe(false);
  expect(mockRouter.refresh).toHaveBeenCalledTimes(3);
});

it('hides content and goes to sign-in on sign-out', () => {
  renderReady();
  emit('SIGNED_OUT', null);
  expect(shown()).toBe(false);
  expect(mockRouter.replace).toHaveBeenCalledWith('/auth/login');
});

it('rechecks the stored session on focus when a cross-tab change sent no event', async () => {
  renderReady();
  mockGetSession.mockResolvedValue(stored(session('other', 's9')));
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
  expect(shown()).toBe(false);
  expect(mockRouter.refresh).toHaveBeenCalledTimes(1);
});

it('ignores a stored-session read that finishes after a newer auth event', async () => {
  renderReady();
  let resolve: (value: unknown) => void = () => {};
  mockGetSession.mockReturnValue(new Promise((r) => (resolve = r)));
  act(() => {
    window.dispatchEvent(new Event('focus'));
  });
  emit('SIGNED_IN', session('other', 's9'));
  await act(async () => resolve(stored(session('me', 's1'))));
  expect(shown()).toBe(false);
});

it('hides a back-forward cache restore until the session is confirmed', async () => {
  renderReady();
  let resolve: (value: unknown) => void = () => {};
  mockGetSession.mockReturnValue(new Promise((r) => (resolve = r)));
  const restore = new Event('pageshow');
  Object.defineProperty(restore, 'persisted', { value: true });
  act(() => {
    window.dispatchEvent(restore);
  });
  expect(shown()).toBe(false);

  await act(async () => resolve(stored(session('me', 's1'))));
  expect(shown()).toBe(true);
  expect(mockRouter.refresh).not.toHaveBeenCalled();
});

it('renders without watching when the server has no admin session', () => {
  const { unmount } = render(boundary(null));
  expect(shown()).toBe(true);
  expect(mockListener).toBeNull();
  unmount();
  expect(mockUnsubscribe).not.toHaveBeenCalled();
});

it('unsubscribes on unmount', () => {
  const { unmount } = renderReady();
  unmount();
  expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
});
