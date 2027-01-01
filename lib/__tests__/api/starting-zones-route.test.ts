/** @jest-environment node */

import { GET } from '@/app/api/event/[eventId]/starting-zones/route';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '@/lib/errors';
import { getStartingZoneSuggestions } from '@/lib/services/handicap';

jest.mock('@/lib/services/handicap', () => ({
  getStartingZoneSuggestions: jest.fn(),
}));

const eventId = '00000000-0000-4000-8000-000000000001';
const get = (id = eventId) => GET(new Request('http://localhost/api'), { params: Promise.resolve({ eventId: id }) });

beforeEach(() => jest.clearAllMocks());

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
        event_player_id: '00000000-0000-4000-8000-000000000002',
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
