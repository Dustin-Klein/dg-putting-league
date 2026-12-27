import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PracticePage from '@/app/practice/page';

const game = { id: 'game', mode: 'ladder', rulesVersion: 1, revision: 0, sets: [], finishedAt: null };
const fetchMock = jest.fn();
const originalFetch = global.fetch;
function reply(body: unknown, status = 200) {
  fetchMock.mockResolvedValueOnce({ ok: status === 200, status, json: async () => body });
}

beforeEach(() => {
  global.fetch = fetchMock.mockReset();
});
afterEach(() => {
  global.fetch = originalFetch;
});

it('starts Ladder with fixed stations and prevents replay onto another station', async () => {
  reply(null);
  reply(game);
  reply(null, 409);
  reply({ ...game, revision: 1, sets: [{ attempts: 5, distanceFt: 10, makes: 4 }] });
  const user = userEvent.setup();
  render(<PracticePage />);
  const click = async (name: string) => user.click(await screen.findByRole('button', { name }));
  await click('Ladder');
  expect(screen.getByText(/six sets of five/)).toBeInTheDocument();
  await click('Start');
  expect(JSON.parse(fetchMock.mock.calls[1][1].body).mode).toBe('ladder');
  expect(await screen.findByText('10 ft')).toBeInTheDocument();
  expect(screen.queryByLabelText('Attempts')).toBeNull();
  await click('4 made');
  await click('Reload');
  expect(screen.queryByRole('button', { name: 'Add pending set' })).toBeNull();
  await click('Dismiss entry');
  await click('Resume');
  expect(screen.getByText('15 ft')).toBeInTheDocument();
  expect(screen.getByText('4 pts')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Finish session' })).toBeNull();
});

it('undoes the last pressure putt, checks a tied best for the matching version and replays', async () => {
  const sets = Array.from({ length: 18 }, (_, i) => ({ distanceFt: [15, 25, 20][i % 3], attempts: 1, makes: 1 }));
  const final = { ...game, mode: 'pressure_18', revision: 18, sets };
  reply(final);
  reply({ ...final, revision: 19, sets: sets.slice(0, 17) });
  reply({ ...final, revision: 20 });
  reply({ ...final, revision: 21, finishedAt: '2026-12-25T12:00:00Z', gamePoints: 18 });
  reply({ bests: [
    { mode: 'pressure_18', rulesVersion: 2, gamePoints: 36 },
    { mode: 'pressure_18', rulesVersion: 1, gamePoints: 18 },
  ] });
  reply({ ...game, mode: 'pressure_18', id: 'new' });
  const user = userEvent.setup();
  render(<PracticePage />);
  const click = async (name: string) => user.click(await screen.findByRole('button', { name }));
  await click('Resume');
  await click('Undo');
  expect(screen.getByText('20 ft')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Finish session' })).toBeNull();
  await click('Made');
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toMatchObject({ attempts: 1, distanceFt: 20, makes: 1 });
  fireEvent.click(await screen.findByRole('button', { name: 'Finish session' }));
  expect(await screen.findByText('Your best score')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
  await screen.findByText('0 pts');
  expect(JSON.parse(fetchMock.mock.calls[5][1].body).mode).toBe('pressure_18');
  expect(screen.getByText('15 ft')).toBeInTheDocument();
  expect(screen.getByText('0 pts')).toBeInTheDocument();
});

it('uses the singular for a score of one point', async () => {
  reply({ ...game, mode: 'pressure_18', revision: 1, sets: [{ distanceFt: 15, attempts: 1, makes: 1 }] });
  render(<PracticePage />);
  await userEvent.click(await screen.findByRole('button', { name: 'Resume' }));
  expect(screen.getByText('1 pt')).toBeInTheDocument();
});

it.each([
  [2, 'One putt'],
  [3, 'New spot · One putt'],
  [4, 'One putt'],
])('after %i Pressure 18 putts shows "%s"', async (count, reminder) => {
  const sets = [15, 25, 20, 15].slice(0, count).map(distanceFt => ({ distanceFt, attempts: 1, makes: 1 }));
  reply({ ...game, mode: 'pressure_18', revision: count, sets });
  render(<PracticePage />);
  await userEvent.click(await screen.findByRole('button', { name: 'Resume' }));
  expect(screen.getByText(reminder)).toBeInTheDocument();
});
