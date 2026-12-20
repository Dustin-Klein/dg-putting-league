import { GET as claims } from '@/app/api/site-admin/player-claims/route';
import * as claimRoute from '@/app/api/site-admin/player-claims/[claimId]/route';
import { NextResponse } from 'next/server';
import { GET, POST } from '@/app/api/site-admin/route';
import { PATCH } from '@/app/api/site-admin/players/route';
import { withStrictRateLimit } from '@/lib/middleware/rate-limit';
import { removeSitePlayerLink, getSitePlayerClaims, changeSiteAdmin, correctSitePlayer, getSiteAdminDashboard } from '@/lib/services/site-admin';
import { ConflictError, ForbiddenError } from '@/lib/errors';

jest.mock('@/lib/services/site-admin', () => ({
  removeSitePlayerLink: jest.fn(), getSitePlayerClaims: jest.fn(),
  changeSiteAdmin: jest.fn(), correctSitePlayer: jest.fn(), getSiteAdminDashboard: jest.fn(),
}));
jest.mock('@/lib/middleware/rate-limit', () => ({
  withRateLimit: jest.fn(async () => null), withStrictRateLimit: jest.fn(async () => null),
}));

const url = 'http://localhost/api/site-admin';
const grant = {
  action: 'grant', reason: 'coverage', userId: '12345678-1111-4444-8888-111111111111',
};

const remove = (input: object) => claimRoute.DELETE(
  new Request(url, { method: 'DELETE', body: JSON.stringify(input) }),
  { params: Promise.resolve({ claimId: grant.userId }) });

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
    .mockResolvedValueOnce({ userId: grant.userId, admins: [], audit: [], openPlayerReports: 0 });
  for (const status of [403, 200]) {
    const response = await GET(new Request(url));
    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  }
});

it('keeps claims private and rejects unknown removal reasons and extra fields', async () => {
  jest.mocked(getSitePlayerClaims).mockResolvedValue({ claims: [], reports: [] });
  const response = await claims(new Request(url));
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  expect(await response.json()).toEqual({ claims: [], reports: [] });
  for (const input of [{ reason: 'not_confirmed' }, { reason: 'security', userId: grant.userId }]) {
    expect((await remove(input)).status).toBe(400);
  }
  expect(removeSitePlayerLink).not.toHaveBeenCalled();
});

it('removes only the link named in the path and returns 409 when it changed', async () => {
  jest.mocked(removeSitePlayerLink).mockRejectedValueOnce(new ConflictError('The link has changed.'))
    .mockResolvedValueOnce({ success: true });
  expect((await remove({ reason: 'security' })).status).toBe(409);
  expect((await remove({ reason: 'security' })).status).toBe(200);
  expect(removeSitePlayerLink).toHaveBeenLastCalledWith(grant.userId, { reason: 'security' });
});

it('offers no method but DELETE on a claim, so Next answers POST with 405', () => {
  expect(Object.keys(claimRoute)).toEqual(['DELETE']);
});
