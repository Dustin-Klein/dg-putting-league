import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PracticePage from '@/app/practice/page';

const finished = {
  id: 'session-id', mode: 'free', revision: 2, finishedAt: '2026-12-20T19:30:00Z',
  makes: 3, attempts: 5, gamePoints: null, sets: [{ distanceFt: 20, attempts: 5, makes: 3 }],
};
const first = { sessions: [finished], nextCursor: 'date|session-id' };
const empty = { sessions: [], nextCursor: null };
const fetchMock = jest.fn();
const usualMock = jest.fn();
const originalFetch = global.fetch;
function reply(body: unknown, status = 200) {
  fetchMock.mockResolvedValueOnce({ ok: status === 200, status, json: async () => body });
}
async function openHistory() {
  render(<PracticePage />);
  await screen.findByRole('button', { name: 'Start' });
  await userEvent.click(screen.getByRole('tab', { name: 'History' }));
}

beforeEach(() => {
  fetchMock.mockReset();
  usualMock.mockReset().mockResolvedValue({ ok: true, status: 200, json: async () => ({ distances: [] }) });
  global.fetch = ((url: string, init: RequestInit) => (url.endsWith('/usual') ? usualMock : fetchMock)(url, init)) as typeof fetch;
  reply(null);
});
afterEach(() => {
  global.fetch = originalFetch;
});

it('paginates, shows detail and refreshes history after an uncertain deletion', async () => {
  reply(first);
  reply({ sessions: [{ ...finished, id: 'other', mode: 'ladder', gamePoints: 12 }], nextCursor: null });
  reply(finished);
  fetchMock.mockRejectedValueOnce(new Error('lost response'));
  reply(null, 404);
  reply(empty);
  await openHistory();
  fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
  expect(await screen.findByText('12 pts')).toBeInTheDocument();
  expect(fetchMock.mock.calls[2][0]).toBe('/api/practice/sessions?cursor=date%7Csession-id');
  fireEvent.click(screen.getByRole('button', { name: /Putting practice/ }));
  expect(await screen.findByText('60%')).toBeInTheDocument();
  expect(screen.getByText('3 of 5 putts made')).toBeInTheDocument();
  expect(screen.getByText('1 distance')).toBeInTheDocument();
  expect(screen.getByText(new Date(finished.finishedAt).toLocaleString())).toBeInTheDocument();
  expect(screen.getByText('Set 1 · 20 ft')).not.toBeVisible();
  fireEvent.click(screen.getByText('1 set', { selector: 'summary' }));
  expect(screen.getByText('Set 1 · 20 ft')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(fetchMock).toHaveBeenCalledTimes(4);
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete session' }));
  expect(await screen.findByText('Finish a session to see it here.')).toBeInTheDocument();
  expect(fetchMock.mock.calls[4][1]).toMatchObject({ method: 'DELETE', body: '{"revision":2}' });
  expect(fetchMock.mock.calls[5][0]).toBe('/api/practice/sessions/session-id');
});

it('offers a reload when history is unavailable', async () => {
  reply(null, 500);
  reply(empty);
  await openHistory();
  fireEvent.click(await screen.findByRole('button', { name: 'Reload' }));
  expect(await screen.findByText('Finish a session to see it here.')).toBeInTheDocument();
});

it('aborts an unfinished read on tab change', async () => {
  fetchMock.mockImplementationOnce(() => new Promise(() => {}));
  await openHistory();
  expect(await screen.findByText('Updating history…')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: 'Practice' }));
  expect(fetchMock.mock.calls[1][1].signal.aborted).toBe(true);
});

it('rechecks the exact session after losing both deletion and confirmation responses', async () => {
  fetchMock.mockReset();
  reply({ ...finished, finishedAt: null });
  reply(finished);
  reply(first);
  reply(finished);
  fetchMock.mockRejectedValueOnce(new Error('lost response')).mockRejectedValueOnce(new Error('offline'));
  reply(null, 404);
  reply(empty);
  render(<PracticePage />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Resume' }));
  await user.click(screen.getByRole('button', { name: 'Finish' }));
  await user.click(screen.getByRole('button', { name: 'Finish session' }));
  expect(await screen.findByText(/Session saved/)).toBeInTheDocument();
  await user.click(screen.getByRole('tab', { name: 'History' }));
  await user.click(await screen.findByRole('button', { name: /Putting practice/ }));
  await user.click(await screen.findByRole('button', { name: 'Delete' }));
  await user.click(screen.getByRole('button', { name: 'Delete session' }));
  await user.click(await screen.findByRole('button', { name: 'Reload' }));
  expect(await screen.findByText('Finish a session to see it here.')).toBeInTheDocument();
  expect(fetchMock.mock.calls[6][0]).toBe('/api/practice/sessions/session-id');
  expect(fetchMock.mock.calls.filter(call => call[1].method === 'DELETE')).toHaveLength(1);
  await user.click(screen.getByRole('tab', { name: 'Practice' }));
  expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
  expect(screen.queryByText(/Session saved/)).toBeNull();
});

it.each([401, 403])('clears open private details when deletion returns %i', async status => {
  reply(first);
  reply(finished);
  reply(null, status);
  await openHistory();
  fireEvent.click(await screen.findByRole('button', { name: /Putting practice/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete session' }));
  expect(await screen.findByRole('link', { name: 'Sign in to practice' })).toBeInTheDocument();
  expect(screen.queryByText('Set 1 · 20 ft')).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it('uses the singular for a score of one point', async () => {
  reply({ sessions: [{ ...finished, mode: 'pressure_18', gamePoints: 1 }], nextCursor: null });
  await openHistory();
  expect(await screen.findByText('1 pt')).toBeInTheDocument();
});
