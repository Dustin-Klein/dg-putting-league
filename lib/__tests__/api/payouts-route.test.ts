import { GET } from '@/app/api/event/[eventId]/payouts/route';
import { NotFoundError } from '@/lib/errors';
import { getEventPayouts } from '@/lib/services/event';

jest.mock('@/lib/services/auth/require-event-admin', () => ({ requireEventAdmin: jest.fn() }));

jest.mock('@/lib/services/event', () => ({
  getEventPayouts: jest.fn(),
  updateEventPayouts: jest.fn(),
}));

const get = () => GET(new Request('http://localhost/api/event/event-1/payouts'), {
  params: Promise.resolve({ eventId: 'event-1' }),
});

describe('GET /api/event/[eventId]/payouts', () => {
  it('returns null without an entry fee', async () => {
    jest.mocked(getEventPayouts).mockResolvedValue(null);
    const response = await get();
    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
  });

  it('still returns 404 for a missing event', async () => {
    jest.mocked(getEventPayouts).mockRejectedValue(new NotFoundError('Event not found'));
    expect((await get()).status).toBe(404);
  });
});
