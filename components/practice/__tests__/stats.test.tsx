import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PracticePage from '@/app/practice/page';

const overall = { sessions: 2, attempts: 15, makes: 5, accuracy: 100 / 3 };
const stats = { overall, distances: [{ ...overall, distanceFt: 20 }], bests: [] };
const empty = { overall: { attempts: 0 }, distances: [], bests: [] };
const fetchMock = jest.fn();
const originalFetch = global.fetch;
function reply(body: unknown) {
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => body });
}
async function openStats() {
  const user = userEvent.setup();
  render(<PracticePage />);
  await screen.findByRole('button', { name: 'Start' });
  await user.click(screen.getByRole('tab', { name: 'Stats' }));
  return user;
}

beforeEach(() => {
  global.fetch = fetchMock.mockReset();
  reply(null);
});
afterEach(() => {
  global.fetch = originalFetch;
});

it('defaults to putting practice and shows counts and precision', async () => {
  reply(stats);
  await openStats();
  expect(fetchMock.mock.calls[1][0]).toBe('/api/practice/stats?mode=free');
  expect(await screen.findByText('2 sessions · 15 attempts')).toBeInTheDocument();
  expect(screen.getByRole('row', { name: /20 ft/ })).toHaveTextContent(/^20 ft5\/1533\.3%$/);
});

it('cancels stale requests, shows bests per version and refreshes on tab entry', async () => {
  fetchMock.mockImplementationOnce(() => new Promise(() => {}));
  reply(empty);
  reply({ ...stats, bests: [{ mode: 'ladder', rulesVersion: 1, gamePoints: 74 }] });
  reply(empty);
  const user = await openStats();
  await user.selectOptions(screen.getByLabelText('Mode'), 'ladder');
  expect(fetchMock.mock.calls[1][1].signal.aborted).toBe(true);
  expect(await screen.findByText(/No completed sessions/)).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Mode'), 'all');
  expect(await screen.findByText('74 pts')).toBeInTheDocument();
  expect(screen.getByText(/Ladder · Rules v1/)).toBeInTheDocument();
  await user.click(screen.getByRole('tab', { name: 'Practice' }));
  await user.click(screen.getByRole('tab', { name: 'Stats' }));
  expect(fetchMock.mock.calls[4][0]).toBe('/api/practice/stats?mode=all');
  expect(await screen.findByText(/No completed sessions/)).toBeInTheDocument();
  expect(screen.queryByText('74 pts')).toBeNull();
});

it('distinguishes a failed read from no attempts and permits retry', async () => {
  fetchMock.mockResolvedValueOnce({ ok: false });
  reply(empty);
  const user = await openStats();
  await user.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(await screen.findByText(/No completed sessions/)).toBeInTheDocument();
});

it.each([401, 403])('hides the practice page when a new stats read returns %i', async status => {
  reply(stats);
  fetchMock.mockResolvedValueOnce({ ok: false, status });
  const user = await openStats();
  await user.selectOptions(screen.getByLabelText('Mode'), 'all');
  expect(await screen.findByRole('link', { name: 'Sign in to practice' })).toBeInTheDocument();
  expect(screen.queryByText(/sessions ·/)).toBeNull();
});

it('uses the singular for a best of one point', async () => {
  reply({ ...stats, bests: [{ mode: 'pressure_18', rulesVersion: 1, gamePoints: 1 }] });
  await openStats();
  expect(await screen.findByText('1 pt')).toBeInTheDocument();
});
