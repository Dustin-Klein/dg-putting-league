import { NextRequest, NextResponse } from 'next/server';
import { GET } from '@/app/api/public/event/[eventId]/second-chance/route';
import { withPublicBracketRateLimit } from '@/lib/middleware/rate-limit';
import { getEventAccess, getEventLink } from '@/lib/repositories/event-repository.db';

jest.mock('@/lib/db/client', () => ({ _getDb: () => ({}) }));
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }),
}));
jest.mock('@/lib/repositories/event-repository.db', () => ({
  getEventAccess: jest.fn(),
  getEventLink: jest.fn(),
  getSecondChanceChild: async () => null,
}));
jest.mock('@/lib/middleware/rate-limit', () => ({ withPublicBracketRateLimit: jest.fn(async () => null) }));
jest.mock('@/lib/utils/request-id', () => ({ getRequestId: jest.fn() }));

const eventId = '61059756-3aaf-46ce-a9a9-d4ca7c74dcfc';
const request = new NextRequest(`http://localhost/api/public/event/${eventId}/second-chance`);
const read = () => GET(request, { params: Promise.resolve({ eventId }) });

describe('public second chance', () => {
  beforeEach(() => jest.clearAllMocks());

  it('hides the signup from signed-out viewers even when qualification is public', async () => {
    jest.mocked(getEventAccess).mockResolvedValue({
      id: eventId, league_id: 'league', admin_role: null, status: 'pre-bracket', qualification_round_enabled: true,
    });
    expect((await read()).status).toBe(404);
    expect(getEventLink).not.toHaveBeenCalled();
  });

  it('returns only a null signup when there is no child', async () => {
    const event = { id: eventId, league_id: 'league', status: 'bracket' as const };
    jest.mocked(getEventAccess).mockResolvedValue({ ...event, admin_role: null, qualification_round_enabled: false });
    jest.mocked(getEventLink).mockResolvedValue({ ...event, parent_event_id: null, link_type: null });
    expect(await (await read()).json()).toEqual({ signup: null });
  });

  it('shares the bracket limit before looking up the event', async () => {
    jest.mocked(withPublicBracketRateLimit).mockResolvedValueOnce(new NextResponse(null, { status: 429 }));
    expect((await read()).status).toBe(429);
    expect(withPublicBracketRateLimit).toHaveBeenCalledWith(request);
    expect(getEventAccess).not.toHaveBeenCalled();
  });
});
