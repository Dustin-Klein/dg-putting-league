import { DELETE, GET, POST } from '@/app/api/me/player/route';
import { POST as REPORT } from '@/app/api/me/player/report/route';
import { ConflictError, NotFoundError, UnauthorizedError } from '@/lib/errors';
import { consumeRateLimit } from '@/lib/services/auth/rate-limit-service';
import { claimPlayer, getMyPlayerState, reportPlayer, unlinkPlayer } from '@/lib/services/player-claim';

jest.mock('@/lib/services/player-claim', () => ({
  getMyPlayerState: jest.fn(), claimPlayer: jest.fn(), reportPlayer: jest.fn(), unlinkPlayer: jest.fn(),
}));
jest.mock('@/lib/services/auth/rate-limit-service', () => ({
  consumeRateLimit: jest.fn(), peekRateLimit: jest.fn(),
}));

const url = 'http://localhost/api/me/player';
const id = '12345678-1111-4444-8888-111111111111';
const get = (query = '') => GET(new Request(url + query));
const post = () => POST(new Request(url, { method: 'POST', body: JSON.stringify({ playerId: id }) }));
const unlink = () => DELETE(new Request(url, { method: 'DELETE', body: JSON.stringify({ claimId: id }) }));
const report = (body: unknown) => REPORT(new Request(url + '/report', {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
}));

const countRequests = (count: number) =>
  jest.mocked(consumeRateLimit).mockResolvedValueOnce({ count, resetTime: Date.now() + 60_000 });

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(consumeRateLimit).mockResolvedValue({ count: 1, resetTime: Date.now() + 60_000 });
});

it('returns private player states, forwards only the requested identifiers', async () => {
  const linked = { claim: { id }, claimed: true, report: null };
  const free = { claim: null, claimed: false, report: null };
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
});

it.each([
  ['a read of your own player', () => get(), 'self', 500],
  ['a read about one player', () => get('?playerId=' + id), 'GET', 60],
  ['a read with an empty player', () => get('?playerId='), 'GET', 60],
  ['a claim', post, 'POST', 60],
  ['an unlink', unlink, 'DELETE', 60],
  ['a report', () => report({ playerId: id, note: 'x' }), 'report', 10],
])('counts %s separately, with its own limit', async (_name, send, counter, limit) => {
  for (const service of [getMyPlayerState, claimPlayer, unlinkPlayer, reportPlayer]) {
    jest.mocked(service).mockResolvedValue({ claim: null, claimed: null, report: null });
  }
  countRequests(limit);
  expect((await send()).status).not.toBe(429);
  countRequests(limit + 1);
  expect((await send()).status).toBe(429);
  expect(jest.mocked(consumeRateLimit).mock.calls).toEqual(
    Array(2).fill(['unknown:me:player:' + counter, 60_000]));
});

it('reads the state without a player and rejects an invalid one', async () => {
  const state = { claim: null, claimed: null, report: null };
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
  countRequests(61);
  jest.mocked(getMyPlayerState).mockRejectedValueOnce(new UnauthorizedError());
  jest.mocked(claimPlayer).mockRejectedValueOnce(new NotFoundError());
  jest.mocked(unlinkPlayer).mockRejectedValueOnce(new ConflictError());
  const responses = [await post(), await get(), await post(), await unlink()];
  expect(responses.map(r => r.status)).toEqual([429, 401, 404, 409]);
  expect(claimPlayer).toHaveBeenCalledTimes(1);
  for (const r of responses) expect(r.headers.get('Cache-Control')).toBe('private, no-store');
});

it('trims the note, keeps its line breaks and accepts 1 to 500 characters', async () => {
  const state = { claim: null, claimed: true, report: { id, status: 'open' } };
  jest.mocked(reportPlayer).mockResolvedValue(state as never);
  for (const [note, sent] of [
    ['  Ask Sam\nor Alex \n', 'Ask Sam\nor Alex'], ['x', 'x'], [` ${'x'.repeat(500)} `, 'x'.repeat(500)],
  ]) {
    const response = await report({ playerId: id, note });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toEqual(state);
    expect(reportPlayer).toHaveBeenLastCalledWith({ playerId: id, note: sent });
  }
});

it('rejects invalid reports without echoing or logging the note', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation();
  const marker = 'secret-note';
  try {
    for (const body of [
      '{"note":"' + marker, { playerId: id }, { playerId: id, note: '' }, { playerId: id, note: ' \n ' },
      { playerId: id, note: marker + 'x'.repeat(490) }, { playerId: id, note: marker + '\0x' },
      { playerId: 'x', note: marker }, { playerId: id, note: marker, reporterId: id },
    ]) {
      const response = await report(body);
      expect(response.status).toBe(400);
      expect(await response.text()).not.toContain(marker);
    }
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(marker);
  } finally {
    log.mockRestore();
  }
  expect(reportPlayer).not.toHaveBeenCalled();
});

it('keeps report errors and rate limits private', async () => {
  countRequests(11);
  jest.mocked(reportPlayer).mockRejectedValueOnce(new UnauthorizedError())
    .mockRejectedValueOnce(new NotFoundError()).mockRejectedValueOnce(new ConflictError());
  for (const status of [429, 401, 404, 409]) {
    const response = await report({ playerId: id, note: 'x' });
    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  }
  expect(reportPlayer).toHaveBeenCalledTimes(3);
});
