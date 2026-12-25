import { GET } from '@/app/api/event/[eventId]/partner-access-code/route';
import { ForbiddenError, UnauthorizedError } from '@/lib/errors';
import { getPartnerAccessCode } from '@/lib/services/bracket/partner-access-code';

jest.mock('@/lib/services/bracket/partner-access-code', () => ({ getPartnerAccessCode: jest.fn() }));
jest.mock('@/lib/utils/request-id', () => ({ getRequestId: jest.fn() }));

const read = () => GET(new Request('http://localhost/api/event/event-1/partner-access-code'), {
  params: Promise.resolve({ eventId: 'event-1' }),
});

describe('GET /api/event/[eventId]/partner-access-code', () => {
  it.each(['sc42xy', null])('returns %s uncached', async (code) => {
    jest.mocked(getPartnerAccessCode).mockResolvedValue(code);
    const response = await read();
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ access_code: code });
    expect(getPartnerAccessCode).toHaveBeenCalledWith('event-1');
  });

  it.each([
    [401, new UnauthorizedError('Authentication required')],
    [403, new ForbiddenError('Insufficient permissions')],
  ])('answers %i without a code', async (status, error) => {
    jest.mocked(getPartnerAccessCode).mockRejectedValue(error);
    const response = await read();
    expect(response.status).toBe(status);
    expect(await response.json()).not.toHaveProperty('access_code');
  });
});
