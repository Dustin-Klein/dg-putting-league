/** @jest-environment node */
import { NextRequest, NextResponse } from 'next/server';
import { BadRequestError } from '@/lib/errors';
import { withRateLimit } from '@/lib/middleware/rate-limit';
import { createPlayerInEvent } from '@/lib/services/event-player';
import { POST } from '../route';

jest.mock('@/lib/middleware/rate-limit', () => ({ withRateLimit: jest.fn() }));
jest.mock('@/lib/utils/request-id', () => ({ getRequestId: jest.fn(async () => 'test') }));
jest.mock('@/lib/services/event-player', () => ({ createPlayerInEvent: jest.fn() }));

const EVENT_ID = '33333333-3333-4333-8333-333333333333';
const valid = { name: 'Sam Chains', email: 'sam@example.com' };

const post = (body: unknown, eventId = EVENT_ID) => POST(
  new NextRequest(`http://localhost/api/event/${eventId}/players`, {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }),
  { params: Promise.resolve({ eventId }) },
);

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(withRateLimit).mockResolvedValue(null);
  jest.mocked(createPlayerInEvent).mockResolvedValue({ id: 'entry-1', player_id: 'player-1', is_new: true } as never);
});

it('passes trimmed input to the service and returns the entry', async () => {
  const response = await post({
    name: '  Sam Chains ', email: ' sam@example.com ', nickname: ' Sam ', default_pool: 'A', league_id: 'ignored',
  });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ success: true, data: { id: 'entry-1', player_id: 'player-1', is_new: true } });
  expect(createPlayerInEvent).toHaveBeenCalledWith(EVENT_ID, {
    name: 'Sam Chains', email: 'sam@example.com', nickname: 'Sam', defaultPool: 'A',
  });
  expect(withRateLimit).toHaveBeenCalledWith(expect.anything(), 'players:create');
});

it.each([
  ['a blank name', { ...valid, name: '  ' }],
  ['a missing email', { name: valid.name }],
  ['a malformed email', { ...valid, email: 'sam' }],
  ['an unknown pool', { ...valid, default_pool: 'C' }],
  ['malformed JSON', '{'],
])('rejects %s', async (_label, body) => {
  const response = await post(body);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: 'Invalid request data' });
  expect(createPlayerInEvent).not.toHaveBeenCalled();
});

it('rejects an event id that is not a uuid', async () => {
  expect((await post(valid, 'nope')).status).toBe(400);
  expect(createPlayerInEvent).not.toHaveBeenCalled();
});

it('returns service errors through handleError', async () => {
  jest.mocked(createPlayerInEvent).mockRejectedValue(new BadRequestError('Players can only be added to events in pre-bracket status'));
  const response = await post(valid);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: 'Players can only be added to events in pre-bracket status' });
});

it('stops at the rate limit', async () => {
  jest.mocked(withRateLimit).mockResolvedValue(NextResponse.json({}, { status: 429 }));
  expect((await post(valid)).status).toBe(429);
  expect(createPlayerInEvent).not.toHaveBeenCalled();
});
