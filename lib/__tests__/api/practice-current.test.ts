import { randomUUID } from 'node:crypto';
import { GET, POST } from '@/app/api/practice/current/route';
import { ConflictError, UnauthorizedError } from '@/lib/errors';
import { withPracticeRateLimit } from '@/lib/middleware/rate-limit';
import { currentPractice, startPractice } from '@/lib/services/practice/current';

jest.mock('@/lib/services/practice/current', () => ({ currentPractice: jest.fn(), startPractice: jest.fn() }));
jest.mock('@/lib/middleware/rate-limit', () => ({ withPracticeRateLimit: jest.fn() }));

const url = 'http://localhost/api/practice/current';
const start = { id: randomUUID(), mode: 'free' };
const post = (input: unknown) => POST(new Request(url, {
  method: 'POST', body: typeof input === 'string' ? input : JSON.stringify(input),
}));

beforeEach(() => jest.clearAllMocks());

it('returns private JSON for an empty draft, a start and errors', async () => {
  jest.mocked(currentPractice).mockResolvedValueOnce(null).mockRejectedValueOnce(new UnauthorizedError());
  const session = {
    ...start, mode: 'free', revision: 0, rulesVersion: 1, startedAt: new Date().toISOString(),
    finishedAt: null, gamePoints: null, sets: [],
  } as const;
  jest.mocked(startPractice).mockResolvedValueOnce({ ...session, sets: [] }).mockRejectedValueOnce(new ConflictError());
  const responses = [await GET(new Request(url)), await post(start), await GET(new Request(url)), await post(start)];
  expect(responses.map(r => r.status)).toEqual([200, 200, 401, 409]);
  expect(await responses[0].json()).toBeNull();
  expect(await responses[1].json()).toEqual(session);
  expect(startPractice).toHaveBeenCalledWith(start);
  expect(withPracticeRateLimit).toHaveBeenCalledTimes(4);
  for (const response of responses) expect(response.headers.get('Cache-Control')).toBe('private, no-store');
});

it('rejects malformed JSON, invalid ids, unknown modes and forged owners', async () => {
  for (const input of ['{', { ...start, id: 'x' }, { ...start, mode: 'bad' }, { ...start, ownerId: randomUUID() }]) {
    expect((await post(input)).status).toBe(400);
  }
  expect(startPractice).not.toHaveBeenCalled();
});
