import { NextResponse } from 'next/server';
import { GET, POST } from '@/app/api/site-admin/route';
import { PATCH } from '@/app/api/site-admin/players/route';
import { withStrictRateLimit } from '@/lib/middleware/rate-limit';
import { changeSiteAdmin, correctSitePlayer, getSiteAdminDashboard } from '@/lib/services/site-admin';
import { ForbiddenError } from '@/lib/errors';

jest.mock('@/lib/services/site-admin', () => ({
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
    .mockResolvedValueOnce({ userId: grant.userId, admins: [], audit: [] });
  for (const status of [403, 200]) {
    const response = await GET(new Request(url));
    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  }
});
