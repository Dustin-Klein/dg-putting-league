import { render, screen } from '@testing-library/react';
import type { User } from '@supabase/supabase-js';
import { ForbiddenError, UnauthorizedError } from '@/lib/errors';
import { requireAuthenticatedUser } from '@/lib/services/auth';
import { getMyPlayerClaim } from '@/lib/services/player-claim';
import type { PlayerClaimStatus } from '@/lib/types/player-claim';
import MyPlayerPage from '../page';

jest.mock('next/navigation', () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
}));
jest.mock('@/lib/errors', () => jest.requireActual('@/lib/errors/custom-errors'));
jest.mock('@/lib/services/auth', () => ({ requireAuthenticatedUser: jest.fn() }));
jest.mock('@/lib/services/player-claim', () => ({ getMyPlayerClaim: jest.fn() }));

const mockClaim = jest.mocked(getMyPlayerClaim);
const claim = (status: PlayerClaimStatus) => ({
  id: 'claim-1',
  status,
  requestedAt: '2026-12-19T00:00:00Z',
  player: { id: 'player-1', player_number: 184, full_name: 'Jamie Fox' },
});

beforeEach(() => {
  jest.mocked(requireAuthenticatedUser).mockResolvedValue({ email: 'jamie@example.com' } as User);
});

it('opens the linked profile', async () => {
  mockClaim.mockResolvedValue(claim('approved'));
  await expect(MyPlayerPage()).rejects.toThrow('REDIRECT /player/184');
});

it('says a pending request is waiting and links to that profile', async () => {
  mockClaim.mockResolvedValue(claim('pending'));
  render(await MyPlayerPage());
  expect(screen.getByText(/Jamie Fox \(#184\).*site admin still needs to confirm/)).toBeInTheDocument();
  expect(screen.getByText('Signed in as jamie@example.com')).toBeInTheDocument();
  expect(screen.getByRole('link')).toHaveAttribute('href', '/player/184');
});

it.each([
  ['no request', null],
  ['a rejected request', claim('rejected')],
])('explains how to link a player with %s', async (_label, result) => {
  mockClaim.mockResolvedValue(result);
  render(await MyPlayerPage());
  expect(screen.getByText(/isn’t linked to a player yet/)).toBeInTheDocument();
  expect(screen.queryByText(/Jamie Fox/)).not.toBeInTheDocument();
  expect(screen.getByText('Signed in as jamie@example.com')).toBeInTheDocument();
  expect(screen.getByRole('link')).toHaveAttribute('href', '/players');
});

it.each([
  ['a signed-out visitor', new UnauthorizedError()],
  ['an anonymous session', new ForbiddenError()],
])('sends %s to sign in and back', async (_label, error) => {
  mockClaim.mockRejectedValue(error);
  await expect(MyPlayerPage()).rejects.toThrow('REDIRECT /auth/login?next=%2Fme');
});

it('leaves other failures to the error page', async () => {
  mockClaim.mockRejectedValue(new Error('database down'));
  await expect(MyPlayerPage()).rejects.toThrow('database down');
});
