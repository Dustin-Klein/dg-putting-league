import { randomUUID } from 'node:crypto';
import { GET } from '@/app/api/practice/sessions/route';
import { practiceHistory } from '@/lib/services/practice/history';

jest.mock('@/lib/services/practice/history', () => ({ practiceHistory: jest.fn() }));
jest.mock('@/lib/middleware/rate-limit', () => ({ withPracticeRateLimit: jest.fn() }));

const get = (query: string) => GET(new Request('http://localhost/api/practice/sessions?' + query));

it('rejects invalid cursors and owner overrides', async () => {
  const id = randomUUID();
  for (const query of [
    'cursor=', 'cursor=no', 'ownerId=' + id, 'cursor=2026-01-01T00:00:00.123456Z|bad',
    'cursor=2026-02-30T00:00:00.123456Z|' + id, 'cursor=0000-01-01T00:00:00.123456Z|' + id,
    'cursor=2026-01-01T00:00:00.123456Z|' + id + '|extra',
  ]) {
    const response = await get(query);
    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  }
  expect(practiceHistory).not.toHaveBeenCalled();
});
