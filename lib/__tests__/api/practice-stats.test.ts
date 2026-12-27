import { GET } from '@/app/api/practice/stats/route';
import { practiceStats } from '@/lib/services/practice/stats';

jest.mock('@/lib/services/practice/stats', () => ({ practiceStats: jest.fn() }));
jest.mock('@/lib/middleware/rate-limit', () => ({ withPracticeRateLimit: jest.fn() }));
const get = (query = '') => GET(new Request('http://localhost/api/practice/stats?' + query));

it('defaults to free practice and accepts an explicit mode', async () => {
  jest.mocked(practiceStats).mockResolvedValue({
    distances: [], bests: [], overall: { sessions: 0, attempts: 0, makes: 0, accuracy: null },
  });
  const response = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  expect(practiceStats).toHaveBeenCalledWith('free');
  expect((await get('mode=pressure_18')).status).toBe(200);
  expect(practiceStats).toHaveBeenCalledWith('pressure_18');
});

it('rejects invalid filters and owner overrides', async () => {
  jest.clearAllMocks();
  for (const query of ['mode=unknown', 'period=all', 'ownerId=fake']) {
    expect((await get(query)).status).toBe(400);
  }
  expect(practiceStats).not.toHaveBeenCalled();
});
