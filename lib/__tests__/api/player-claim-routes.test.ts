import { NextResponse } from 'next/server';
import { DELETE, GET, POST } from '@/app/api/me/player/route';
import { ConflictError, NotFoundError, UnauthorizedError } from '@/lib/errors';
import { withRateLimit, withStrictRateLimit } from '@/lib/middleware/rate-limit';
import { cancelPlayerClaim, getMyPlayerClaim, requestPlayerClaim } from '@/lib/services/player-claim';

jest.mock('@/lib/services/player-claim', () => ({
  getMyPlayerClaim: jest.fn(), requestPlayerClaim: jest.fn(), cancelPlayerClaim: jest.fn(),
}));
jest.mock('@/lib/middleware/rate-limit', () => ({
  withRateLimit: jest.fn(), withStrictRateLimit: jest.fn(),
}));

const url = 'http://localhost/api/me/player';
const id = '12345678-1111-4444-8888-111111111111';
const post = () => POST(new Request(url, { method: 'POST', body: JSON.stringify({ playerId: id }) }));
const cancel = () => DELETE(new Request(url, { method: 'DELETE', body: JSON.stringify({ claimId: id }) }));

beforeEach(() => jest.clearAllMocks());

it('returns private claim envelopes and forwards only the requested identifiers', async () => {
  const claim = { id, status: 'pending' };
  (requestPlayerClaim as jest.Mock).mockResolvedValueOnce(claim);
  (getMyPlayerClaim as jest.Mock).mockResolvedValueOnce(claim);
  for (const [response, expected] of [[await post(), claim], [await GET(new Request(url)), claim], [await cancel(), null]] as const) {
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ claim: expected });
  }
  expect(requestPlayerClaim).toHaveBeenCalledWith(id);
  expect(cancelPlayerClaim).toHaveBeenCalledWith(id);
  expect(withRateLimit).toHaveBeenCalledTimes(1);
  expect(withStrictRateLimit).toHaveBeenCalledTimes(2);
});

it('rejects malformed JSON, invalid ids and extra fields before calling services', async () => {
  for (const body of ['{', '{"playerId":"x"}', JSON.stringify({ playerId: id, userId: id })]) {
    expect((await POST(new Request(url, { method: 'POST', body }))).status).toBe(400);
  }
  const body = JSON.stringify({ claimId: id, userId: id });
  expect((await DELETE(new Request(url, { method: 'DELETE', body }))).status).toBe(400);
  expect(requestPlayerClaim).not.toHaveBeenCalled();
  expect(cancelPlayerClaim).not.toHaveBeenCalled();
});

it('keeps errors and rate limits private', async () => {
  jest.mocked(withStrictRateLimit).mockResolvedValueOnce(NextResponse.json({}, { status: 429 }));
  jest.mocked(getMyPlayerClaim).mockRejectedValueOnce(new UnauthorizedError());
  jest.mocked(requestPlayerClaim).mockRejectedValueOnce(new NotFoundError());
  jest.mocked(cancelPlayerClaim).mockRejectedValueOnce(new ConflictError());
  const responses = [await post(), await GET(new Request(url)), await post(), await cancel()];
  expect(responses.map(r => r.status)).toEqual([429, 401, 404, 409]);
  expect(requestPlayerClaim).toHaveBeenCalledTimes(1);
  for (const r of responses) expect(r.headers.get('Cache-Control')).toBe('private, no-store');
});
