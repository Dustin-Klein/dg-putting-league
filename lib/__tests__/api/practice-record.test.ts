import { randomUUID } from 'node:crypto';
import { DELETE, GET, PATCH } from '@/app/api/practice/sessions/[id]/route';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { deletePractice, practiceDetail, recordPractice } from '@/lib/services/practice/record';

jest.mock('@/lib/services/practice/record', () => ({
  deletePractice: jest.fn(), practiceDetail: jest.fn(), recordPractice: jest.fn(),
}));
jest.mock('@/lib/middleware/rate-limit', () => ({ withPracticeRateLimit: jest.fn() }));

const id = randomUUID();
const context = { params: Promise.resolve({ id }) };
const url = 'http://localhost/api/practice/sessions/' + id;
const append = { revision: 1, action: 'append', distanceFt: 20, attempts: 5, makes: 2 };
const patch = (body: unknown) => PATCH(new Request(url, { method: 'PATCH', body: JSON.stringify(body) }), context);
const del = (body: unknown) => DELETE(new Request(url, { method: 'DELETE', body: JSON.stringify(body) }), context);
beforeEach(() => jest.clearAllMocks());

it('validates counts, bounds, actions and revisions before writing', async () => {
  for (const invalid of [
    { revision: -1 }, { distanceFt: 0 }, { distanceFt: 101 }, { attempts: 21 }, { attempts: 0 },
    { makes: -1 }, { makes: 6 }, { makes: 1.5 }, { action: 'undo' }, { gamePoints: 3 }, { ownerId: id },
  ]) expect((await patch({ ...append, ...invalid })).status).toBe(400);
  expect((await del({ revision: 1, ownerId: id })).status).toBe(400);
  expect((await GET(new Request(url), { params: Promise.resolve({ id: 'bad' }) })).status).toBe(400);
  expect(recordPractice).not.toHaveBeenCalled();
  expect(deletePractice).not.toHaveBeenCalled();
  expect(practiceDetail).not.toHaveBeenCalled();
});

it('uses private responses for missing, stale and successful requests', async () => {
  jest.mocked(practiceDetail).mockRejectedValueOnce(new NotFoundError());
  jest.mocked(recordPractice).mockRejectedValueOnce(new ConflictError());
  jest.mocked(deletePractice).mockResolvedValueOnce(null);
  const responses = [await GET(new Request(url), context), await patch(append), await del({ revision: 0 })];
  expect(responses.map(r => r.status)).toEqual([404, 409, 200]);
  expect(await responses[2].json()).toBeNull();
  expect(practiceDetail).toHaveBeenCalledWith(id);
  expect(recordPractice).toHaveBeenCalledWith(id, append);
  expect(deletePractice).toHaveBeenCalledWith(id, 0);
  for (const r of responses) expect(r.headers.get('Cache-Control')).toBe('private, no-store');
});
