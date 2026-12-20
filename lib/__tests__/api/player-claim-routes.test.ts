import { NextResponse } from 'next/server';
import { DELETE, GET, POST } from '@/app/api/me/player/route';
import { ConflictError, NotFoundError, UnauthorizedError } from '@/lib/errors';
import { withRateLimit } from '@/lib/middleware/rate-limit';
import { claimPlayer, getMyPlayerState, unlinkPlayer } from '@/lib/services/player-claim';

jest.mock('@/lib/services/player-claim', () => ({
  getMyPlayerState: jest.fn(), claimPlayer: jest.fn(), unlinkPlayer: jest.fn(),
}));
jest.mock('@/lib/middleware/rate-limit', () => ({
  withRateLimit: jest.fn(),
}));

const url = 'http://localhost/api/me/player';
const id = '12345678-1111-4444-8888-111111111111';
const get = (query = '') => GET(new Request(url + query));
const post = () => POST(new Request(url, { method: 'POST', body: JSON.stringify({ playerId: id }) }));
const unlink = () => DELETE(new Request(url, { method: 'DELETE', body: JSON.stringify({ claimId: id }) }));

beforeEach(() => jest.clearAllMocks());

it('returns private player states, forwards only the requested identifiers and allows 60 changes a minute', async () => {
  const linked = { claim: { id, status: 'approved' }, claimed: true };
  const free = { claim: null, claimed: false };
  (claimPlayer as jest.Mock).mockResolvedValueOnce(linked);
  (getMyPlayerState as jest.Mock).mockResolvedValueOnce(linked);
  (unlinkPlayer as jest.Mock).mockResolvedValueOnce(free);
  for (const [response, expected] of [[await post(), linked], [await get('?playerId=' + id), linked], [await unlink(), free]] as const) {
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toEqual(expected);
  }
  expect(claimPlayer).toHaveBeenCalledWith(id);
  expect(getMyPlayerState).toHaveBeenCalledWith(id);
  expect(unlinkPlayer).toHaveBeenCalledWith(id);
  // No third argument: the default limit of 60 a minute applies.
  expect(jest.mocked(withRateLimit).mock.calls).toEqual(
    ['POST', 'GET', 'DELETE'].map(method => [expect.any(Request), 'me:player:' + method]));
});

it('reads the state without a player and rejects an invalid one', async () => {
  const state = { claim: null, claimed: null };
  (getMyPlayerState as jest.Mock).mockResolvedValueOnce(state);
  expect(await (await get()).json()).toEqual(state);
  expect(getMyPlayerState).toHaveBeenCalledWith(undefined);
  for (const query of ['?playerId=', '?playerId=x']) expect((await get(query)).status).toBe(400);
  expect(getMyPlayerState).toHaveBeenCalledTimes(1);
});

it('rejects malformed JSON, invalid ids and extra fields before calling services', async () => {
  for (const body of ['{', '{"playerId":"x"}', JSON.stringify({ playerId: id, userId: id })]) {
    expect((await POST(new Request(url, { method: 'POST', body }))).status).toBe(400);
  }
  const body = JSON.stringify({ claimId: id, userId: id });
  expect((await DELETE(new Request(url, { method: 'DELETE', body }))).status).toBe(400);
  expect(claimPlayer).not.toHaveBeenCalled();
  expect(unlinkPlayer).not.toHaveBeenCalled();
});

it('keeps errors and rate limits private', async () => {
  jest.mocked(withRateLimit).mockResolvedValueOnce(NextResponse.json({}, { status: 429 }));
  jest.mocked(getMyPlayerState).mockRejectedValueOnce(new UnauthorizedError());
  jest.mocked(claimPlayer).mockRejectedValueOnce(new NotFoundError());
  jest.mocked(unlinkPlayer).mockRejectedValueOnce(new ConflictError());
  const responses = [await post(), await get(), await post(), await unlink()];
  expect(responses.map(r => r.status)).toEqual([429, 401, 404, 409]);
  expect(claimPlayer).toHaveBeenCalledTimes(1);
  for (const r of responses) expect(r.headers.get('Cache-Control')).toBe('private, no-store');
});
