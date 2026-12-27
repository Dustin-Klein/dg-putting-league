import { POST } from '@/app/api/event/[eventId]/lanes/route';
import { assignLaneToMatch } from '@/lib/services/bracket';

jest.mock('@/lib/services/auth/require-event-admin', () => ({ requireEventAdmin: jest.fn() }));
jest.mock('@/lib/services/lane', () => ({ resolveMatchDisplayNumber: async () => null }));
jest.mock('@/lib/services/bracket', () => ({ assignLaneToMatch: jest.fn() }));
jest.mock('@/lib/utils/request-id', () => ({ getRequestId: jest.fn() }));

it('returns 404 without assigning a lane when the match number is unknown', async () => {
  const request = new Request('http://localhost/api/event/e1/lanes', {
    method: 'POST',
    body: JSON.stringify({ action: 'assign', laneId: 'lane1', matchNumber: 99 }),
  });

  const response = await POST(request, { params: Promise.resolve({ eventId: 'e1' }) });

  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ error: 'Match M99 not found' });
  expect(assignLaneToMatch).not.toHaveBeenCalled();
});
