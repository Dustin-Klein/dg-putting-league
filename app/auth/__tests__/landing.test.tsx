/** @jest-environment node */
import { UnauthorizedError } from '@/lib/errors';
import { isAnyLeagueAdmin } from '@/lib/repositories/league-repository.db';
import { findAccountClaim } from '@/lib/repositories/player-claim-repository.db';
import { authorizeAuthenticated } from '@/lib/services/auth';
import { logger } from '@/lib/utils/logger';
import LandingPage from '../landing/page';

jest.mock('next/navigation', () => ({
  redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); },
}));
jest.mock('@/lib/services/auth', () => ({ authorizeAuthenticated: jest.fn() }));
jest.mock('@/lib/utils/request-id', () => ({ getRequestId: async () => 'request-id' }));
jest.mock('@/lib/repositories/league-repository.db', () => ({ isAnyLeagueAdmin: jest.fn() }));
jest.mock('@/lib/repositories/player-claim-repository.db', () => ({ findAccountClaim: jest.fn() }));

it.each([
  ['approved', false, '/player/184'],
  ['approved', true, '/admin/leagues'],
  [null, true, '/admin/leagues'],
  [null, false, '/admin/leagues'],
  ['pending', false, '/admin/leagues'],
  ['rejected', false, '/admin/leagues'],
] as const)('routes claim=%s organizer=%s to %s', async (status, organizer, path) => {
  const pg = {};
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg, user: { id: 'account' } });
  (findAccountClaim as jest.Mock).mockResolvedValue(status && { status, player: { player_number: 184 } });
  jest.mocked(isAnyLeagueAdmin).mockResolvedValue(organizer);

  await expect(LandingPage()).rejects.toThrow(`REDIRECT ${path}`);
  expect(findAccountClaim).toHaveBeenCalledWith(pg, 'account');
  if (status === 'approved') expect(isAnyLeagueAdmin).toHaveBeenCalledWith(pg, 'account');
});

it('logs a failed claim lookup and falls back to the leagues page', async () => {
  const log = jest.spyOn(logger, 'error').mockImplementation(() => {});
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: {}, user: { id: 'account' } });
  jest.mocked(findAccountClaim).mockRejectedValueOnce(new Error('Claim lookup failed'));

  try {
    await expect(LandingPage()).rejects.toThrow('REDIRECT /admin/leagues');
    expect(log).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      requestId: 'request-id', message: 'Claim lookup failed',
    }));
  } finally {
    log.mockRestore();
  }
});

it('redirects signed-out visitors to sign in', async () => {
  jest.mocked(authorizeAuthenticated).mockRejectedValue(new UnauthorizedError());
  await expect(LandingPage()).rejects.toThrow('REDIRECT /auth/login');
});
