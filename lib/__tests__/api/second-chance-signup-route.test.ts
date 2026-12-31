import { NextRequest } from 'next/server';
import { GET } from '@/app/api/event/[eventId]/second-chance/signup/route';
import { getEventAccess, getEventLink } from '@/lib/repositories/event-repository.db';

jest.mock('@/lib/db/client', () => ({ _getDb: () => ({}) }));
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'viewer' } } }) } }),
}));
jest.mock('@/lib/repositories/event-repository.db', () => ({
  getEventAccess: jest.fn(),
  getEventLink: jest.fn(),
  getSecondChanceChild: async () => null,
}));
jest.mock('@/lib/utils/request-id', () => ({ getRequestId: jest.fn() }));

const eventId = '61059756-3aaf-46ce-a9a9-d4ca7c74dcfc';
const event = { id: eventId, league_id: 'league', status: 'bracket' as const };
const request = new NextRequest(`http://localhost/api/event/${eventId}/second-chance/signup`);
const read = () => GET(request, { params: Promise.resolve({ eventId }) });

describe('admin second-chance signup', () => {
  beforeEach(() => jest.clearAllMocks());

  it('refuses non-admins even when the bracket is public', async () => {
    jest.mocked(getEventAccess).mockResolvedValue({ ...event, admin_role: null, qualification_round_enabled: false });
    expect((await read()).status).toBe(403);
    expect(getEventLink).not.toHaveBeenCalled();
  });

  it('returns a null signup for an admin when there is no child', async () => {
    jest.mocked(getEventAccess).mockResolvedValue({ ...event, admin_role: 'admin', qualification_round_enabled: false });
    jest.mocked(getEventLink).mockResolvedValue({ ...event, parent_event_id: null, link_type: null });
    const response = await read();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ signup: null });
  });
});
