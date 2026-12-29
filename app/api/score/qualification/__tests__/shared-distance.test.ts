/** @jest-environment node */

import { POST as postGroup } from '../frames/route';
import { POST as postSingle } from '../[eventPlayerId]/route';
import { recordQualificationScore, recordQualificationScores } from '@/lib/services/qualification';
import { ConflictError } from '@/lib/errors';

jest.mock('@/lib/services/qualification', () => ({
  getPlayerQualificationData: jest.fn(),
  recordQualificationScore: jest.fn(),
  recordQualificationScores: jest.fn(),
}));
jest.mock('@/lib/middleware/rate-limit', () => ({
  withScoringRateLimit: jest.fn().mockResolvedValue(null),
  recordAccessCodeFailure: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/lib/utils', () => ({ validateCsrfOrigin: jest.fn() }));

const id = '00000000-0000-4000-8000-000000000001';
const post = (body: object) => new Request('http://localhost/api/score/qualification', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ access_code: 'abcdef', frame_number: 1, ...body }),
});
const routes = {
  group: {
    service: recordQualificationScores as jest.Mock,
    send: (body: object) => postGroup(post({ scores: [{ event_player_id: id, putts_made: 2 }], ...body })),
  },
  single: {
    service: recordQualificationScore as jest.Mock,
    send: (body: object) => postSingle(post({ putts_made: 2, ...body }), { params: Promise.resolve({ eventPlayerId: id }) }),
  },
};

describe.each(['group', 'single'] as const)('%s qualification save', (kind) => {
  const { service, send } = routes[kind];
  beforeEach(() => jest.clearAllMocks());

  it.each([
    [{ qualification_distance_ft: 24.5 }, 24.5],
    [{ qualification_distance_ft: null }, null],
    [{}, undefined],
  ])('passes on the distance shown for %j', async (body, shown) => {
    service.mockResolvedValue({});
    expect((await send(body)).status).toBe(200);
    expect(service.mock.calls[0].at(-1)).toBe(shown);
  });

  it('answers a refused distance with 409 and its message', async () => {
    service.mockRejectedValue(new ConflictError('Reload this page'));
    const response = await send({});
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: 'Reload this page' });
  });
});
