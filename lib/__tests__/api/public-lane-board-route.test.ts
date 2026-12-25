import { NextRequest, NextResponse } from 'next/server';
import { GET } from '@/app/api/public/event/[eventId]/lane-board/route';
import { NotFoundError } from '@/lib/errors';
import { withPublicBracketRateLimit } from '@/lib/middleware/rate-limit';
import { getPublicLaneBoard } from '@/lib/services/bracket/lane-board';
import type { LaneBoard } from '@/lib/types/lane-board';

jest.mock('@/lib/services/bracket/lane-board', () => ({ getPublicLaneBoard: jest.fn() }));
jest.mock('@/lib/middleware/rate-limit', () => ({ withPublicBracketRateLimit: jest.fn(async () => null) }));
jest.mock('@/lib/utils/request-id', () => ({ getRequestId: jest.fn() }));

const eventId = '61059756-3aaf-46ce-a9a9-d4ca7c74dcfc';
const request = new NextRequest(`http://localhost/api/public/event/${eventId}/lane-board`);
const read = () => GET(request, { params: Promise.resolve({ eventId }) });

describe('public lane board', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns the board of the requested event', async () => {
    const board: LaneBoard = {
      title: 'League', event: 'main', event_status: 'bracket', partner_event_id: null, lanes: [], on_deck: [],
    };
    jest.mocked(getPublicLaneBoard).mockResolvedValue(board);
    const response = await read();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(board);
    expect(getPublicLaneBoard).toHaveBeenCalledWith(eventId);
  });

  it('returns 404 for an event the viewer may not see', async () => {
    jest.mocked(getPublicLaneBoard).mockRejectedValue(new NotFoundError('Event not found'));
    expect((await read()).status).toBe(404);
  });

  it('shares the bracket limit before reading the board', async () => {
    jest.mocked(withPublicBracketRateLimit).mockResolvedValueOnce(new NextResponse(null, { status: 429 }));
    expect((await read()).status).toBe(429);
    expect(withPublicBracketRateLimit).toHaveBeenCalledWith(request);
    expect(getPublicLaneBoard).not.toHaveBeenCalled();
  });
});
