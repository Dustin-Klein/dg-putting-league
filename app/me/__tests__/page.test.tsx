import { render, screen } from '@testing-library/react';
import type { User } from '@supabase/supabase-js';
import { ForbiddenError, UnauthorizedError } from '@/lib/errors';
import { requireAuthenticatedUser } from '@/lib/services/auth';
import { getMyPlayerState } from '@/lib/services/player-claim';
import MyPlayerPage from '../page';

jest.mock('next/navigation', () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
}));
jest.mock('@/lib/errors', () => jest.requireActual('@/lib/errors/custom-errors'));
jest.mock('@/lib/services/auth', () => ({ requireAuthenticatedUser: jest.fn() }));
jest.mock('@/lib/services/player-claim', () => ({ getMyPlayerState: jest.fn() }));

const mockState = jest.mocked(getMyPlayerState);
const player = { id: 'player-1', player_number: 184, full_name: 'Jamie Fox' };
const NONE = { claim: null, claimed: null, report: null };

beforeEach(() => {
  jest.mocked(requireAuthenticatedUser).mockResolvedValue({ email: 'jamie@example.com' } as User);
});

it('opens the linked profile', async () => {
  mockState.mockResolvedValue({ ...NONE, claim: { id: 'claim-1', claimedAt: '2026-12-19T00:00:00Z', player } });
  await expect(MyPlayerPage()).rejects.toThrow('REDIRECT /player/184');
});

it('names an open report and links to that profile', async () => {
  mockState.mockResolvedValue({ ...NONE, report: { id: 'report-1', status: 'open', player } });
  render(await MyPlayerPage());
  const name = screen.getByRole('link', { name: 'Jamie Fox' });
  expect(name).toHaveAttribute('href', '/player/184');
  expect(name.parentElement).toHaveTextContent('You reported that Jamie Fox (#184) is you.');
  expect(screen.getByRole('link', { name: 'View profile' })).toHaveAttribute('href', '/player/184');
});

it.each([
  ['no report', null],
  ['a dismissed report', { id: 'report-1', status: 'dismissed' as const, player }],
])('explains how to link a player with %s', async (_label, report) => {
  mockState.mockResolvedValue({ ...NONE, report });
  render(await MyPlayerPage());
  expect(screen.getByText(/isn’t linked to a player yet.*link it from there/)).toBeInTheDocument();
  expect(screen.getByText('Signed in as jamie@example.com')).toBeInTheDocument();
  expect(screen.getByRole('link')).toHaveAttribute('href', '/players');
});

it.each([
  ['a signed-out visitor', new UnauthorizedError()],
  ['an anonymous session', new ForbiddenError()],
])('sends %s to sign in and back', async (_label, error) => {
  mockState.mockRejectedValue(error);
  await expect(MyPlayerPage()).rejects.toThrow('REDIRECT /auth/login?next=%2Fme');
});

it('leaves other failures to the error page', async () => {
  mockState.mockRejectedValue(new Error('database down'));
  await expect(MyPlayerPage()).rejects.toThrow('database down');
});
