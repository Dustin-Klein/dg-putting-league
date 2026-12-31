import { NextRequest, NextResponse } from 'next/server';
import { DELETE, PUT } from '@/app/api/event/[eventId]/second-chance/declines/[playerId]/route';
import { withRateLimit } from '@/lib/middleware/rate-limit';
import { setSecondChanceDecline } from '@/lib/services/event';
import { BadRequestError } from '@/lib/errors';

jest.mock('@/lib/services/event', () => ({ setSecondChanceDecline: jest.fn() }));
jest.mock('@/lib/middleware/rate-limit', () => ({ withRateLimit: jest.fn(async () => null) }));
jest.mock('@/lib/utils/request-id', () => ({ getRequestId: jest.fn() }));

const eventId = 'aa5d6961-691d-4064-ac60-a07abba0af94';
const playerId = '6f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f';
const context = { params: Promise.resolve({ eventId, playerId }) };

describe.each([['PUT', PUT, true], ['DELETE', DELETE, false]] as const)('%s second-chance decline', (method, handler, declined) => {
  const req = new NextRequest(`http://localhost/api/event/${eventId}/second-chance/declines/${playerId}`, { method });
  beforeEach(() => jest.clearAllMocks());

  it('returns the updated roster', async () => {
    const roster = {
      parent_event_id: 'p', parent_status: 'bracket' as const, status: 'created' as const,
      pending: [], declined: [], not_eliminated: [], can_sync: true,
    };
    jest.mocked(setSecondChanceDecline).mockResolvedValue(roster);
    expect(await (await handler(req, context)).json()).toEqual(roster);
    expect(setSecondChanceDecline).toHaveBeenCalledWith(eventId, playerId, declined);
  });

  it('rejects invalid IDs and rate limited requests before the service', async () => {
    for (const key of ['eventId', 'playerId']) {
      const params = Promise.resolve({ eventId, playerId, [key]: 'invalid' });
      expect((await handler(req, { params })).status).toBe(400);
    }
    jest.mocked(withRateLimit).mockResolvedValueOnce(new NextResponse(null, { status: 429 }));
    expect((await handler(req, context)).status).toBe(429);
    expect(setSecondChanceDecline).not.toHaveBeenCalled();
  });

  it('maps service errors', async () => {
    jest.mocked(setSecondChanceDecline).mockRejectedValueOnce(new BadRequestError('Signup closed'));
    expect((await handler(req, context)).status).toBe(400);
  });
});
