import { createClient } from '@/lib/supabase/server';
import { isSiteAdmin } from '@/lib/repositories/site-admin-repository.db';
import { isAnyLeagueAdmin } from '@/lib/repositories/league-repository.db';
import { authorizeAnyLeagueAdmin, authorizeSiteAdmin, getAdminSessionIdentity, getSiteAdminAccess } from '@/lib/services/auth';
import { changeSitePlayerClaim, getSitePlayerClaims, changeSiteAdmin, correctSitePlayer, getSiteAdminDashboard, getSitePlayer } from '@/lib/services/site-admin';
import { ForbiddenError, UnauthorizedError } from '@/lib/errors';
import { siteAdminChangeSchema, siteAdminCorrectionSchema } from '@/lib/types/site-admin';

jest.mock('@/lib/db/client', () => ({ _getDb: () => ({}) }));
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
jest.mock('@/lib/repositories/site-admin-repository.db', () => ({ isSiteAdmin: jest.fn() }));
jest.mock('@/lib/repositories/league-repository.db', () => ({ isAnyLeagueAdmin: jest.fn() }));

const id = '12345678-1111-4444-8888-111111111111';
const user = {
  id, factors: [{ factor_type: 'totp', status: 'verified' }],
  user_metadata: { isSiteAdmin: true, aal: 'aal2', amr: ['totp'] },
};
const verifiedClaims = { sub: id, aal: 'aal2', amr: [{ method: 'totp', timestamp: 1730000000 }] };
const getUser = jest.fn();
const getClaims = jest.fn();
const change = { userId: id, action: 'grant', reason: 'coverage' } as const;
const correction = {
  playerId: id, expected: { full_name: 'Before', nickname: null },
  full_name: 'After', nickname: null, reason: 'typo',
} as const;

beforeEach(() => {
  jest.resetAllMocks();
  (createClient as jest.Mock).mockResolvedValue({ auth: { getUser, getClaims } });
  getUser.mockResolvedValue({ data: { user } });
  getClaims.mockResolvedValue({ data: { claims: verifiedClaims } });
  jest.mocked(isSiteAdmin).mockResolvedValue(true);
});

it('exposes only the signed account and session UUIDs, including a fresh login for the same account', async () => {
  for (const sessionId of ['12345678-2222-4444-8888-111111111111', '12345678-3333-4444-8888-111111111111']) {
    getClaims.mockResolvedValueOnce({ data: { claims: { ...verifiedClaims, session_id: sessionId } } });
    expect(await getAdminSessionIdentity()).toEqual({ userId: id, sessionId });
  }
  expect(isSiteAdmin).not.toHaveBeenCalled();
});

it.each([
  { data: null, error: new Error('invalid session') },
  { data: { claims: verifiedClaims } },
  { data: { claims: { ...verifiedClaims, session_id: 'invalid' } } },
  { data: { claims: { ...verifiedClaims, session_id: id, sub: null } } },
  { data: { claims: { ...verifiedClaims, session_id: id, is_anonymous: true } } },
])('omits identity for unverified or incomplete sessions', async result => {
  getClaims.mockResolvedValueOnce(result);
  expect(await getAdminSessionIdentity()).toBeNull();
});

it('returns no access anonymously and prevents unauthenticated operations', async () => {
  getUser.mockResolvedValue({ data: { user: null } });
  expect(await getSiteAdminAccess()).toEqual({ isSiteAdmin: false, aal2: false });
  await expect(authorizeSiteAdmin()).rejects.toThrow(UnauthorizedError);
  expect(isSiteAdmin).not.toHaveBeenCalled();
});

async function expectClaimsForbidden() {
  await expect(getSitePlayerClaims()).rejects.toThrow(ForbiddenError);
  await expect(changeSitePlayerClaim(id, { decision: 'approve', reason: 'confirmed_in_person' })).rejects.toThrow(ForbiddenError);
  await expect(changeSitePlayerClaim(id, { decision: 'remove', reason: 'security' })).rejects.toThrow(ForbiddenError);
}

it('denies every site operation to a league admin regardless of metadata or MFA', async () => {
  jest.mocked(isAnyLeagueAdmin).mockResolvedValue(true);
  jest.mocked(isSiteAdmin).mockResolvedValue(false);
  await expect(getSiteAdminDashboard()).rejects.toThrow(ForbiddenError);
  await expectClaimsForbidden();
  await expect(getSitePlayer(id)).rejects.toThrow(ForbiddenError);
  await expect(changeSiteAdmin(change)).rejects.toThrow(ForbiddenError);
  await expect(correctSitePlayer(correction)).rejects.toThrow(ForbiddenError);
  expect(isSiteAdmin).toHaveBeenCalledWith(expect.anything(), id);
});

it.each([
  { data: { claims: { ...verifiedClaims, aal: 'aal1' } } },
  { data: { claims: { ...verifiedClaims, sub: 'someone-else' } } },
  { data: { claims: { sub: id, aal: 'aal2' } } },
  { data: { claims: { ...verifiedClaims, amr: ['password', 'mfa/phone'] } } },
  { data: { claims: { ...verifiedClaims, amr: [{ method: 'mfa/recovery_code', timestamp: 1730000000 }] } } },
  { data: { claims: { ...verifiedClaims, amr: 'totp' } } },
  { data: null, error: new Error('verification failed') },
])('permits only MFA setup when the verified AAL2 claim is missing or mismatched', async response => {
  getClaims.mockResolvedValue(response);
  await expectClaimsForbidden();
  expect(await getSiteAdminAccess()).toEqual({ isSiteAdmin: true, aal2: false });
  await expect(authorizeSiteAdmin()).rejects.toThrow(ForbiddenError);
});

it.each([
  { amr: ['password', 'totp'] },
  { amr: ['password', 'mfa/totp'] },
  { amr: [{ method: 'mfa/totp', timestamp: 1730000000 }] },
  { amr: [{ method: 'totp', timestamp: 1730000000 }] },
])('accepts signed authenticator evidence in $amr', async ({ amr }) => {
  getClaims.mockResolvedValue({ data: { claims: { ...verifiedClaims, amr } } });
  await expect(authorizeSiteAdmin()).resolves.toMatchObject({ user });
});

it.each([
  { factors: [] },
  { factors: [{ factor_type: 'phone', status: 'verified' }] },
  { factors: [{ factor_type: 'totp', status: 'unverified' }, { factor_type: 'webauthn', status: 'verified' }] },
])('denies a previously elevated session without a live verified TOTP factor', async ({ factors }) => {
  getUser.mockResolvedValue({ data: { user: { ...user, factors } } });
  await expect(authorizeSiteAdmin()).rejects.toThrow(ForbiddenError);
});

it('authorizes shared player operations with a verified site grant even without local roles', async () => {
  jest.mocked(isAnyLeagueAdmin).mockResolvedValue(false);
  expect(await getSiteAdminAccess()).toEqual({ isSiteAdmin: true, aal2: true });
  await expect(authorizeSiteAdmin()).resolves.toMatchObject({ user });
  await expect(authorizeAnyLeagueAdmin()).resolves.toMatchObject({ user });
  expect(isAnyLeagueAdmin).not.toHaveBeenCalled();
  jest.mocked(isSiteAdmin).mockResolvedValue(false);
  await expect(authorizeAnyLeagueAdmin()).rejects.toThrow(ForbiddenError);
});

it('limits write inputs to UUIDs, controlled reasons and the two player names', () => {
  expect(siteAdminChangeSchema.safeParse({ ...change, actorId: id }).success).toBe(false);
  expect(siteAdminChangeSchema.safeParse({ ...change, userId: 'invalid' }).success).toBe(false);
  expect(siteAdminChangeSchema.safeParse({ ...change, reason: '' }).success).toBe(false);
  expect(siteAdminCorrectionSchema.safeParse({ ...correction, reason: undefined }).success).toBe(false);
  expect(siteAdminCorrectionSchema.safeParse({ ...correction, player_number: 42 }).success).toBe(false);
  expect(siteAdminCorrectionSchema.safeParse({ ...correction, full_name: ' ' }).success).toBe(false);
  expect(siteAdminCorrectionSchema.parse({ ...correction, full_name: ' After ' })).toEqual(correction);
});

it('preserves an unchanged legacy value during a correction', () => {
  const legacy = { ...correction, expected: { ...correction.expected, nickname: ' @ace ' }, nickname: ' @ace ' };
  expect(siteAdminCorrectionSchema.parse(legacy)).toEqual(legacy);
  expect(siteAdminCorrectionSchema.safeParse({ ...legacy, nickname: '@changed' }).success).toBe(false);
});
