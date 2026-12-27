import { randomUUID } from 'node:crypto';
import { GET } from '@/app/api/practice/sessions/[id]/usual/route';
import { BadRequestError, NotFoundError, UnauthorizedError } from '@/lib/errors';
import { practiceUsual } from '@/lib/services/practice/usual';

jest.mock('@/lib/services/practice/usual', () => ({ practiceUsual: jest.fn() }));
jest.mock('@/lib/middleware/rate-limit', () => ({ withPracticeRateLimit: jest.fn() }));

const id = randomUUID();
const get = (sessionId: string) => GET(new Request(`http://localhost/api/practice/sessions/${sessionId}/usual`),
  { params: Promise.resolve({ id: sessionId }) });

it('validates the session id and returns private totals', async () => {
  expect((await get('invalid')).status).toBe(400);
  expect(practiceUsual).not.toHaveBeenCalled();
  const usual = { distances: [{ distanceFt: 15, attempts: 10, makes: 6 }] };
  jest.mocked(practiceUsual).mockResolvedValueOnce(usual);
  const response = await get(id);
  expect(practiceUsual).toHaveBeenCalledWith(id);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(usual);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
});

it.each([
  [401, new UnauthorizedError()], [400, new BadRequestError()], [404, new NotFoundError()],
] as const)('returns a private %i response', async (status, error) => {
  jest.mocked(practiceUsual).mockRejectedValueOnce(error);
  const response = await get(id);
  expect(response.status).toBe(status);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
});
