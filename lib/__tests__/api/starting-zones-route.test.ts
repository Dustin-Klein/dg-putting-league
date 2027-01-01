/** @jest-environment node */

import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/event/[eventId]/starting-zones/route';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '@/lib/errors';
import { withRateLimit } from '@/lib/middleware/rate-limit';
import { confirmStartingZones, getStartingZoneSuggestions } from '@/lib/services/handicap';

jest.mock('@/lib/services/handicap', () => ({
  getStartingZoneSuggestions: jest.fn(),
  confirmStartingZones: jest.fn(),
}));
jest.mock('@/lib/middleware/rate-limit', () => ({
  withRateLimit: jest.fn(async () => null),
}));
jest.mock('@/lib/utils', () => ({
  validateCsrfOrigin: jest.fn(),
}));

const eventId = '00000000-0000-4000-8000-000000000001';
const entryId = '00000000-0000-4000-8000-000000000002';
const get = (id = eventId) => GET(new Request('http://localhost/api'), { params: Promise.resolve({ eventId: id }) });
const post = (body: unknown, id = eventId) =>
  POST(
    new NextRequest('http://localhost/api', { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({ eventId: id }) }
  );

beforeEach(() => jest.clearAllMocks());

describe('GET /api/event/[eventId]/starting-zones', () => {
  it('returns starting-zone suggestions for an event admin', async () => {
    const payload = {
      event_id: eventId,
      qualification_distance_ft: 27,
      zones: [
        { zone: 1, distance_ft: 21 },
        { zone: 2, distance_ft: 27 },
        { zone: 3, distance_ft: 33 },
      ],
      players: [
        {
          event_player_id: entryId,
          player_id: '00000000-0000-4000-8000-000000000003',
          player_name: 'Alex New',
          player_number: 42,
          frames_completed: 5,
          frames_required: 5,
          putts_made: 12,
          putts_attempted: 15,
          current_zone: 2,
          suggested_zone: 3,
          revision: 'abc123',
          confirmed: false,
          score_changed: false,
        },
      ],
    };
    (getStartingZoneSuggestions as jest.Mock).mockResolvedValue(payload);

    const response = await get();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(payload);
    expect(getStartingZoneSuggestions).toHaveBeenCalledWith(eventId);
  });

  it('rejects an invalid event ID without calling the service', async () => {
    const response = await get('not-a-uuid');
    expect(response.status).toBe(400);
    expect(getStartingZoneSuggestions).not.toHaveBeenCalled();
  });

  it.each([
    ['401 unauthorized', new UnauthorizedError('Authentication required'), 401],
    ['403 forbidden', new ForbiddenError('Insufficient permissions'), 403],
    ['404 not found', new NotFoundError('Event not found'), 404],
  ])('maps %s through handleError', async (_label, error, status) => {
    (getStartingZoneSuggestions as jest.Mock).mockRejectedValue(error);
    const response = await get();
    expect(response.status).toBe(status);
  });
});

describe('POST /api/event/[eventId]/starting-zones', () => {
  const validRow = {
    event_player_id: entryId,
    zone: 3,
    revision: 'rev-1',
    expected_zone: 2,
    expected_confirmed: false,
  };
  const validBody = { assignments: [validRow] };

  it('confirms starting zones using standard rate limiting and returns the refreshed payload', async () => {
    const payload = { event_id: eventId, qualification_distance_ft: 27, zones: [], players: [] };
    (confirmStartingZones as jest.Mock).mockResolvedValue(payload);

    const response = await post(validBody);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(payload);
    expect(withRateLimit).toHaveBeenCalledWith(expect.any(NextRequest), 'event:handicap:starting-zones');
    expect(confirmStartingZones).toHaveBeenCalledWith(eventId, validBody.assignments);
  });

  it.each([
    ['invalid event ID', validBody, 'not-a-uuid'],
    ['empty assignments', { assignments: [] }, eventId],
    ['duplicate event_player_id', {
      assignments: [validRow, { ...validRow, zone: 2 }],
    }, eventId],
    ['missing revision', {
      assignments: [{ event_player_id: entryId, zone: 2, expected_zone: 2, expected_confirmed: false }],
    }, eventId],
    ['missing expected_zone', {
      assignments: [{ event_player_id: entryId, zone: 2, revision: 'rev-1', expected_confirmed: false }],
    }, eventId],
    ['missing expected_confirmed', {
      assignments: [{ event_player_id: entryId, zone: 2, revision: 'rev-1', expected_zone: 2 }],
    }, eventId],
    ['zone 0', { assignments: [{ ...validRow, zone: 0 }] }, eventId],
    ['null body', null, eventId],
  ])('rejects %s with 400 without calling the service', async (_label, body, id) => {
    const response = await post(body, id);
    expect(response.status).toBe(400);
    expect(confirmStartingZones).not.toHaveBeenCalled();
  });

  it.each([
    ['400 bad request', new BadRequestError('Zone 9 does not exist in this league'), 400],
    ['401 unauthorized', new UnauthorizedError('Authentication required'), 401],
    ['403 forbidden', new ForbiddenError('Insufficient permissions'), 403],
    ['409 conflict', new ConflictError('Avery Fox’s qualification score changed. No zones were saved. Check the list again.'), 409],
  ])('maps %s through handleError', async (_label, error, status) => {
    (confirmStartingZones as jest.Mock).mockRejectedValue(error);
    const response = await post(validBody);
    expect(response.status).toBe(status);
  });
});
