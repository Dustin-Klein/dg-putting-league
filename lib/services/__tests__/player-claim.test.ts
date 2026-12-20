import { ForbiddenError, UnauthorizedError } from '@/lib/errors';
import { authorizeAuthenticated } from '@/lib/services/auth';
import { cancelPlayerClaim, getMyPlayerClaim, requestPlayerClaim } from '@/lib/services/player-claim';

jest.mock('@/lib/services/auth', () => ({ authorizeAuthenticated: jest.fn() }));

it.each([
  ['read', getMyPlayerClaim],
  ['request', () => requestPlayerClaim('player')],
  ['cancel', () => cancelPlayerClaim('claim')],
] as const)('refuses signed-out and anonymous accounts for %s', async (_, action) => {
  (authorizeAuthenticated as jest.Mock)
    .mockRejectedValueOnce(new UnauthorizedError())
    .mockResolvedValueOnce({ user: { id: 'anonymous', is_anonymous: true } });
  await expect(action()).rejects.toThrow(UnauthorizedError);
  await expect(action()).rejects.toThrow(ForbiddenError);
});
