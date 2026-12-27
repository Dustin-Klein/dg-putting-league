import { act, fireEvent, render, screen, within } from '@testing-library/react';
import PracticePage from '@/app/practice/page';

const draft = { id: 'session-id', mode: 'free', revision: 0, sets: [], finishedAt: null };
const set = { attempts: 5, makes: 4, distanceFt: 15 };
const saved = { ...draft, revision: 1, sets: [set] };
const fetchMock = jest.fn();
const usualMock = jest.fn();
const originalFetch = global.fetch;
function reply(body: unknown, status = 200) {
  fetchMock.mockResolvedValueOnce({ ok: status === 200, status, json: async () => body, headers: new Headers({ 'Retry-After': '2' }) });
}
async function click(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
}

beforeEach(() => {
  fetchMock.mockReset();
  usualMock.mockReset().mockResolvedValue({ ok: true, status: 200, json: async () => ({ distances: [] }) });
  global.fetch = ((url: string, init: RequestInit) => (url.endsWith('/usual') ? usualMock : fetchMock)(url, init)) as typeof fetch;
});
afterEach(() => {
  global.fetch = originalFetch;
  jest.useRealTimers();
});

it('names the default mode apart from the page', async () => {
  reply(null);
  reply(draft);
  render(<PracticePage />);
  expect(screen.getByRole('heading', { level: 1, name: 'Practice' })).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Putting practice', pressed: true })).toBeInTheDocument();
  await click('Start');
  expect(await screen.findByRole('heading', { level: 2, name: 'Putting practice' })).toBeInTheDocument();
});

it('starts, saves at the default station, undoes, and records custom sets', async () => {
  reply(null);
  reply(draft);
  reply(saved);
  reply({ ...draft, revision: 2 });
  reply({ ...saved, revision: 3, sets: [{ ...set, makes: 3 }] });
  reply({ ...saved, revision: 4, sets: [{ ...set, makes: 3 }, { attempts: 2, makes: 1, distanceFt: 20 }] });
  render(<PracticePage />);
  await click('Start');
  await click('4 made');
  expect(await screen.findByText('4/5')).toBeInTheDocument();
  expect(fetchMock.mock.calls[2][0]).toBe('/api/practice/sessions/session-id');
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ ...set, action: 'append', revision: 0 });
  await click('Undo');
  await screen.findByText('0/0');
  await click('3 made');
  await screen.findByText('3/5');
  await click('20 ft');
  fireEvent.change(screen.getByLabelText('Attempts'), { target: { value: '2' } });
  await click('1 made');
  expect(await screen.findByText('4/7')).toBeInTheDocument();
  expect(JSON.parse(fetchMock.mock.calls[5][1].body)).toEqual({ action: 'append', revision: 3, attempts: 2, makes: 1, distanceFt: 20 });
});

it('checks a lost save before retrying, without duplicating the set', async () => {
  reply(draft);
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  reply(saved);
  render(<PracticePage />);
  await click('Resume');
  await click('4 made');
  expect(await screen.findByText(/Pending set/)).toBeInTheDocument();
  expect(screen.getByLabelText('Attempts')).toBeDisabled();
  await click('Retry');
  expect(await screen.findByText('4/5')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(fetchMock.mock.calls[2][1].method).toBe('GET');
});

it('keeps input visible and waits for Retry-After', async () => {
  jest.useFakeTimers();
  reply(draft);
  reply(null, 429);
  render(<PracticePage />);
  await click('Resume');
  await click('4 made');
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(retry).toBeDisabled();
  expect(screen.getByText(/Pending set/)).toBeInTheDocument();
  act(() => jest.advanceTimersByTime(2000));
  expect(retry).toBeEnabled();
});

it('hides private content when sign-in expires', async () => {
  reply(saved);
  reply(null, 401);
  render(<PracticePage />);
  await click('Resume');
  await click('Undo');
  expect(await screen.findByRole('link', { name: 'Sign in to practice' })).toBeInTheDocument();
  expect(screen.queryByText('4/5')).toBeNull();
});

it('retains a conflicting set across reload and only adds it with explicit approval', async () => {
  reply(draft);
  reply(null, 409);
  reply(saved);
  reply({ ...saved, revision: 2, sets: [set, { ...set, makes: 2, distanceFt: 25 }] });
  render(<PracticePage />);
  await click('Resume');
  await click('25 ft');
  await click('2 made');
  expect(await screen.findByText('Pending set · 2/5 at 25 ft')).toBeInTheDocument();
  await click('Reload');
  expect(await screen.findByText('4/5')).toBeInTheDocument();
  expect(screen.getByText('Pending set · 2/5 at 25 ft')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  await click('Add pending set');
  expect(await screen.findByText('6/10')).toBeInTheDocument();
  expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toEqual({ action: 'append', revision: 1, attempts: 5, makes: 2, distanceFt: 25 });
  expect(screen.queryByText(/Pending set/)).toBeNull();
});

it('finishes with one tap and recovers the saved session after a lost finish response', async () => {
  const session = { ...saved, sets: [{ ...set, makes: 3 }, { attempts: 2, makes: 1, distanceFt: 20 }] };
  reply(session);
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  reply({ ...session, finishedAt: '2026-12-25T12:00:00Z', revision: 2 });
  reply(draft);
  render(<PracticePage />);
  await click('Resume');
  await click('Finish session');
  await click('Retry');
  expect(await screen.findByText('Session saved')).toBeInTheDocument();
  expect(screen.getByText('57%')).toBeInTheDocument();
  expect(screen.getByText('4 of 7 putts made')).toBeInTheDocument();
  expect(screen.getByText('2 distances')).toBeInTheDocument();
  expect(screen.queryByText('4/7')).toBeNull();
  expect(within(screen.getByRole('list', { name: 'Accuracy by distance' })).getAllByRole('listitem').map(item => item.textContent))
    .toEqual(['15 ft 60% · 3/5', '20 ft 50% · 1/2']);
  expect(screen.getByText('2 sets')).toBeInTheDocument();
  expect(screen.queryByText(/Set 1/)).toBeNull();
  expect(fetchMock.mock.calls.map(call => call[1].method)).toEqual(['GET', 'PATCH', 'GET']);
  await click('Practice again');
  expect(await screen.findByText('0/0')).toBeInTheDocument();
});

it('sends one request when finish is tapped twice', async () => {
  let respond: (response: unknown) => void;
  reply(saved);
  fetchMock.mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }));
  render(<PracticePage />);
  await click('Resume');
  const finish = screen.getByRole('button', { name: 'Finish session' });
  act(() => {
    finish.click();
    finish.click();
  });
  expect(finish).toBeDisabled();
  finish.click();
  await act(async () => respond({ ok: true, status: 200, json: async () => ({ ...saved, revision: 2, finishedAt: '2026-12-25T12:00:00Z' }) }));
  expect(await screen.findByText('Session saved')).toBeInTheDocument();
  expect(fetchMock.mock.calls.map(call => call[1].method)).toEqual(['GET', 'PATCH']);
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ action: 'finish', revision: 1 });
});

it.each([['Finish session', saved], ['Practice again', { ...saved, finishedAt: '2026-12-25T12:00:00Z' }]])('ignores a stray tap on a new "%s"', async (name, session) => {
  reply(session);
  render(<PracticePage />);
  if (!session.finishedAt) await click('Resume');
  fireEvent.click(await screen.findByRole('button', { name }), { detail: 2 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('only discards after confirmation and checks a missing session before starting again', async () => {
  reply(saved);
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  reply(null, 404);
  reply(null);
  render(<PracticePage />);
  await click('Discard');
  await click('Cancel');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await click('Discard');
  await click('Discard session');
  await click('Retry');
  expect(await screen.findByRole('button', { name: 'Start' })).toBeEnabled();
  expect(fetchMock.mock.calls.map(call => call[1].method)).toEqual(['GET', 'DELETE', 'GET', 'GET']);
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ revision: 1 });
});

it('recovers the finished summary when a lost finish commits between retry and PATCH', async () => {
  reply(saved);
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  reply(saved);
  reply(null, 409);
  reply({ ...saved, revision: 2, finishedAt: '2026-12-25T12:00:00Z' });
  render(<PracticePage />);
  await click('Resume');
  await click('Finish session');
  await click('Retry');
  expect(await screen.findByText('80%')).toBeInTheDocument();
  expect(fetchMock.mock.calls.map(call => call[1].method)).toEqual(['GET', 'PATCH', 'GET', 'PATCH', 'GET']);
  expect(fetchMock.mock.calls[4][0]).toBe('/api/practice/sessions/session-id');
});
