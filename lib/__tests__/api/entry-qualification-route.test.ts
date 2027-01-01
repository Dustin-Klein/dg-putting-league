/** @jest-environment node */

import { GET, PUT } from '@/app/api/event/[eventId]/entries/[eventPlayerId]/qualification/route';
import { ConflictError, ForbiddenError } from '@/lib/errors';
import { getEntryQualification, saveEntryQualification } from '@/lib/services/qualification';

jest.mock('@/lib/services/qualification', () => ({
  getEntryQualification: jest.fn(),
  saveEntryQualification: jest.fn(),
}));
jest.mock('@/lib/utils', () => ({ validateCsrfOrigin: jest.fn() }));

const eventId = '00000000-0000-4000-8000-000000000001';
const eventPlayerId = '00000000-0000-4000-8000-000000000002';
const context = (id = eventPlayerId) => ({ params: Promise.resolve({ eventId, eventPlayerId: id }) });
const put = (body: unknown) => PUT(new Request('http://localhost/api', { method: 'PUT', body: JSON.stringify(body) }), context());

beforeEach(() => jest.clearAllMocks());

it('saves the listed frames with the distance shown', async () => {
  (saveEntryQualification as jest.Mock).mockResolvedValue({ frames: [] });
  const response = await put({
    frames: [
      { frame_number: 1, putts_made: 2, expected_putts_made: 0 },
      { frame_number: 2, putts_made: 0, expected_putts_made: null },
    ],
    qualification_distance_ft: 24.5,
  });
  expect(response.status).toBe(200);
  expect(saveEntryQualification).toHaveBeenCalledWith(eventId, eventPlayerId, [
    { frameNumber: 1, puttsMade: 2, expectedPuttsMade: 0 },
    { frameNumber: 2, puttsMade: 0, expectedPuttsMade: null },
  ], 24.5);
});

it.each([
  ['no frames', { frames: [] }],
  ['4 putts', { frames: [{ frame_number: 1, putts_made: 4, expected_putts_made: null }] }],
  ['half a putt', { frames: [{ frame_number: 1, putts_made: 1.5, expected_putts_made: null }] }],
  ['frame 0', { frames: [{ frame_number: 0, putts_made: 1, expected_putts_made: null }] }],
  ['no expected putts', { frames: [{ frame_number: 1, putts_made: 1 }] }],
  ['no body', null],
])('rejects %s', async (_case, body) => {
  expect((await put(body)).status).toBe(400);
  expect(saveEntryQualification).not.toHaveBeenCalled();
});

it('rejects an invalid player ID', async () => {
  expect((await GET(new Request('http://localhost/api'), context('nope'))).status).toBe(400);
  expect(getEntryQualification).not.toHaveBeenCalled();
});

it('passes on refusals', async () => {
  (getEntryQualification as jest.Mock).mockRejectedValue(new ForbiddenError('Insufficient permissions'));
  expect((await GET(new Request('http://localhost/api'), context())).status).toBe(403);
  (saveEntryQualification as jest.Mock).mockRejectedValue(new ConflictError('Reload this page'));
  const response = await put({ frames: [{ frame_number: 1, putts_made: 1, expected_putts_made: null }] });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: 'Reload this page' });
});
