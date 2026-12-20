import { GET as claims } from '@/app/api/site-admin/player-claims/route';
import { POST as decide, DELETE as remove } from '@/app/api/site-admin/player-claims/[claimId]/route';
import { NextResponse } from 'next/server';
import { GET, POST } from '@/app/api/site-admin/route';
import { PATCH } from '@/app/api/site-admin/players/route';
import { withStrictRateLimit } from '@/lib/middleware/rate-limit';
import { changeSitePlayerClaim, getSitePlayerClaims, changeSiteAdmin, correctSitePlayer, getSiteAdminDashboard } from '@/lib/services/site-admin';
import { ConflictError, ForbiddenError } from '@/lib/errors';

jest.mock('@/lib/services/site-admin', () => ({
  changeSitePlayerClaim: jest.fn(), getSitePlayerClaims: jest.fn(),
  changeSiteAdmin: jest.fn(), correctSitePlayer: jest.fn(), getSiteAdminDashboard: jest.fn(),
}));
jest.mock('@/lib/middleware/rate-limit', () => ({
  withRateLimit: jest.fn(async () => null), withStrictRateLimit: jest.fn(async () => null),
}));

const url = 'http://localhost/api/site-admin';
const grant = {
  action: 'grant', reason: 'coverage', userId: '12345678-1111-4444-8888-111111111111',
};

beforeEach(() => jest.clearAllMocks());

it('rate limits before processing a privileged mutation', async () => {
  jest.mocked(withStrictRateLimit).mockResolvedValueOnce(NextResponse.json({}, { status: 429 }));
  const response = await POST(new Request(url, { method: 'POST', body: JSON.stringify(grant) }));
  expect(response.status).toBe(429);
  expect(changeSiteAdmin).not.toHaveBeenCalled();
});

it('rejects malformed JSON and extra actor fields', async () => {
  const malformed = new Request(url + '/players', { method: 'PATCH', body: '{' });
  expect((await PATCH(malformed)).status).toBe(400);
  expect(correctSitePlayer).not.toHaveBeenCalled();
  const body = JSON.stringify({ ...grant, actorId: grant.userId });
  expect((await POST(new Request(url, { method: 'POST', body }))).status).toBe(400);
  expect(changeSiteAdmin).not.toHaveBeenCalled();
});

it('never caches the roster or authorization errors', async () => {
  jest.mocked(getSiteAdminDashboard)
    .mockRejectedValueOnce(new ForbiddenError())
    .mockResolvedValueOnce({ userId: grant.userId, admins: [], audit: [], pendingPlayerClaims: 0 });
  for (const status of [403, 200]) {
    const response = await GET(new Request(url));
    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  }
});

it('keeps claims private and rejects mismatched reasons and extra fields', async () => {
  jest.mocked(getSitePlayerClaims).mockResolvedValue({ claims: [] });
  const response = await claims(new Request(url));
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  expect(await response.json()).toEqual({ claims: [] });
  const params = Promise.resolve({ claimId: grant.userId });
  for (const input of [{ decision: 'approve', reason: 'wrong_player' },
    { decision: 'reject', reason: 'confirmed_by_contact' }, { decision: 'reject', reason: 'wrong_player', userId: grant.userId }]) {
    expect((await decide(new Request(url, { method: 'POST', body: JSON.stringify(input) }), { params })).status).toBe(400);
  }
  expect((await remove(new Request(url, { method: 'DELETE', body: '{"reason":"not_confirmed"}' }), { params })).status).toBe(400);
  expect(changeSitePlayerClaim).not.toHaveBeenCalled();
});

it('returns 409 for a contested approval and removes only the link named in the path', async () => {
  const params = Promise.resolve({ claimId: grant.userId });
  jest.mocked(changeSitePlayerClaim).mockRejectedValueOnce(new ConflictError('Already linked.'))
    .mockResolvedValueOnce({ success: true });
  const body = JSON.stringify({ decision: 'approve', reason: 'confirmed_in_person' });
  expect((await decide(new Request(url, { method: 'POST', body }), { params })).status).toBe(409);
  const request = new Request(url, { method: 'DELETE', body: '{"reason":"security"}' });
  expect((await remove(request, { params })).status).toBe(200);
  expect(changeSitePlayerClaim).toHaveBeenLastCalledWith(grant.userId, { decision: 'remove', reason: 'security' });
});
