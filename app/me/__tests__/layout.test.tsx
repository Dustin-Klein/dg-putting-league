import { act, render, screen } from '@testing-library/react';
import type { User } from '@supabase/supabase-js';
import { getAdminSessionIdentity, requireAuthenticatedUser } from '@/lib/services/auth';
import { getMyPlayerClaim } from '@/lib/services/player-claim';
import MyPlayerLayout from '../layout';
import MyPlayerPage from '../page';

const mockRouter = { replace: jest.fn(), refresh: jest.fn() };
let mockListener: (event: string, session: unknown) => void;
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter, redirect: jest.fn() }));
jest.mock('@/lib/errors', () => jest.requireActual('@/lib/errors/custom-errors'));
jest.mock('@/lib/services/auth', () => ({ getAdminSessionIdentity: jest.fn(), requireAuthenticatedUser: jest.fn() }));
jest.mock('@/lib/services/player-claim', () => ({ getMyPlayerClaim: jest.fn() }));
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (listener: typeof mockListener) => {
        mockListener = listener;
        return { data: { subscription: { unsubscribe: jest.fn() } } };
      },
    },
  }),
}));

const session = (userId: string) => ({
  user: { id: userId },
  access_token: `h.${btoa(JSON.stringify({ session_id: `${userId}-session` }))}.sig`,
});
const emit = (event: string, value: unknown) => act(() => mockListener(event, value));

/** What the server sends for /me when this account is signed in. */
async function serve(userId: string, pendingName: string | null) {
  jest.mocked(getAdminSessionIdentity).mockResolvedValue({ userId, sessionId: `${userId}-session` });
  jest.mocked(requireAuthenticatedUser).mockResolvedValue({ email: `${userId}@example.com` } as User);
  jest.mocked(getMyPlayerClaim).mockResolvedValue(pendingName === null ? null : {
    id: 'claim-1',
    status: 'pending',
    requestedAt: '2026-12-19T00:00:00Z',
    player: { id: 'player-1', player_number: 184, full_name: pendingName },
  });
  const layout = MyPlayerLayout({ children: await MyPlayerPage() });
  return layout.type(layout.props);
}

async function openAsJamie() {
  const view = render(await serve('jamie', 'Jamie Fox'));
  emit('INITIAL_SESSION', session('jamie'));
  expect(screen.getByText('Signed in as jamie@example.com')).toBeInTheDocument();
  expect(screen.getByText(/Jamie Fox/)).toBeInTheDocument();
  return view;
}

function expectJamieHidden() {
  expect(screen.queryByText(/jamie@example\.com/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Jamie Fox/)).not.toBeInTheDocument();
}

beforeEach(() => jest.clearAllMocks());

it('hides the account and its claim on sign-out', async () => {
  await openAsJamie();
  emit('SIGNED_OUT', null);
  expectJamieHidden();
  expect(mockRouter.replace).toHaveBeenCalledWith('/auth/login');
});

it('replaces the account and its claim when another account signs in', async () => {
  const { rerender } = await openAsJamie();
  emit('SIGNED_IN', session('robin'));
  expectJamieHidden();
  expect(mockRouter.refresh).toHaveBeenCalledTimes(1);

  rerender(await serve('robin', null));
  expect(screen.getByText('Signed in as robin@example.com')).toBeInTheDocument();
  expectJamieHidden();
});
