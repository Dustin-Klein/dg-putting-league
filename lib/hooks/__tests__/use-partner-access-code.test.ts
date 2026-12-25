/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import { PARTNER_CODE_RETRY_MS, usePartnerAccessCode } from '../use-partner-access-code';

const fetchMock = jest.fn();
const ok = (access_code: string | null) => ({ ok: true, json: async () => ({ access_code }) });
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const open = (partnerId: string | null) =>
  renderHook(({ partner }) => usePartnerAccessCode('event-1', partner), { initialProps: { partner: partnerId } });

beforeEach(() => {
  jest.useFakeTimers();
  fetchMock.mockReset();
  global.fetch = fetchMock;
});
afterEach(() => jest.useRealTimers());

it('reads the code only while there is a partner, and drops it with the partner', async () => {
  fetchMock.mockResolvedValue(ok('sc42xy'));
  const { result, rerender } = open(null);
  await advance(PARTNER_CODE_RETRY_MS);
  expect(fetchMock).not.toHaveBeenCalled();

  rerender({ partner: 'event-2' });
  await advance(0);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/event/event-1/partner-access-code']);
  expect(result.current).toBe('sc42xy');

  rerender({ partner: null });
  expect(result.current).toBeNull();
});

it('retries a failed read until it succeeds, and stops on unmount', async () => {
  fetchMock
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce({ ok: false, json: async () => ({}) })
    .mockResolvedValueOnce(ok('sc42xy'));
  const { result } = open('event-2');
  await advance(PARTNER_CODE_RETRY_MS);
  expect(result.current).toBeNull();
  await advance(PARTNER_CODE_RETRY_MS);
  expect(result.current).toBe('sc42xy');
  await advance(PARTNER_CODE_RETRY_MS * 2);
  expect(fetchMock).toHaveBeenCalledTimes(3);

  fetchMock.mockRejectedValueOnce(new TypeError('offline'));
  const { unmount } = open('event-2');
  await advance(0);
  unmount();
  await advance(PARTNER_CODE_RETRY_MS);
  expect(fetchMock).toHaveBeenCalledTimes(4);
});
