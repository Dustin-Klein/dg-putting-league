import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PracticePage from '@/app/practice/page';
import type { PracticeSession, PracticeSet } from '@/lib/types/practice';
import { SessionSummary } from '../session-summary';

const at = (distanceFt: number, makes: number, attempts: number): PracticeSet => ({ distanceFt, makes, attempts });
const session = (sets: PracticeSet[]): PracticeSession => ({
  id: 'session-id', mode: 'free', rulesVersion: 1, revision: 2, sets, gamePoints: null,
  startedAt: '2026-12-25T11:00:00Z', finishedAt: '2026-12-25T12:00:00Z',
});
const response = (body: unknown, status = 200) => ({ ok: status === 200, status, json: async () => body }) as Response;
const show = (sets: PracticeSet[], ...distances: PracticeSet[]) => {
  const practiceFetch = jest.fn().mockResolvedValue(response({ distances }));
  render(<SessionSummary session={session(sets)} practiceFetch={practiceFetch} />);
  return practiceFetch;
};
const rows = () => within(screen.getByRole('list', { name: 'Accuracy by distance' })).getAllByRole('listitem').map(row => row.textContent);

it('compares a session with the usual rates', async () => {
  const practiceFetch = show([at(15, 18, 20), at(20, 14, 20), at(25, 8, 20)], at(15, 84, 100), at(20, 58, 100), at(25, 47, 100));
  expect(screen.getByText('67%')).toBeInTheDocument();
  expect(screen.getByText('Comparing with your usual…')).toBeInTheDocument();
  expect(await screen.findByText('Better than usual')).toBeInTheDocument();
  expect(practiceFetch.mock.calls[0][0]).toBe('/api/practice/sessions/session-id/usual');
  expect(screen.getByText('You made 67%. From these distances you usually make 63%.')).toBeInTheDocument();
  expect(screen.getByText('40 of 60 made')).toBeInTheDocument();
  expect(screen.getByText('+3.7 pp')).toBeInTheDocument();
  expect(screen.getByText('Your previous 30 days')).toBeInTheDocument();
  expect(screen.queryByText(/compared$/)).toBeNull();
  expect(rows()).toEqual([
    '15 ft 90% · 18/20, usually 84%+6.0 pp', '20 ft 70% · 14/20, usually 58%+12.0 pp', '25 ft 40% · 8/20, usually 47%−7.0 pp',
  ]);
});

it.each([
  ['About your usual', 5, '0.0 pp'],
  ['Below your usual', 2, '−30.0 pp'],
])('shows "%s"', async (headline, makes, change) => {
  show([at(15, makes, 10)], at(15, 10, 20));
  expect(await screen.findByText(headline)).toBeInTheDocument();
  expect(screen.getByText(`You made ${makes}0%. From this distance you usually make 50%.`)).toBeInTheDocument();
  expect(screen.getAllByText(change)).toHaveLength(2);
});

it('names the compared distances when some are left out', async () => {
  show([at(15, 9, 10), at(20, 7, 10), at(25, 0, 10)], at(15, 8, 10), at(20, 6, 10));
  expect(await screen.findByText('From 15 and 20 ft you made 80%. You usually make 70%.')).toBeInTheDocument();
  expect(screen.getByText('20 of 30 putts compared')).toBeInTheDocument();
  expect(rows()[2]).toBe('25 ft 0% · 0/10Not enough history');
});

it('counts the compared distances when there are more than three', async () => {
  show([10, 15, 20, 25, 30].map(ft => at(ft, 5, 5)), ...[10, 15, 20, 25].map(ft => at(ft, 5, 10)));
  expect(await screen.findByText('From the 4 distances with earlier results you made 100%. You usually make 50%.')).toBeInTheDocument();
});

it('keeps the plain result when under half the putts can be compared', async () => {
  show([at(15, 5, 5), at(20, 0, 10)], at(15, 5, 10));
  expect(await screen.findByText('+50.0 pp')).toBeInTheDocument();
  expect(screen.getByText('33%')).toBeInTheDocument();
  expect(screen.queryByText(/usual$|pp$/, { selector: '[role=status] *' })).toBeNull();
});

it('uses the singular for a session of one putt', () => {
  show([at(15, 1, 1)]);
  expect(screen.getByText('1 of 1 putt made')).toBeInTheDocument();
});

it('has no comparison without history', async () => {
  show([at(15, 5, 5)], at(15, 9, 9));
  expect(screen.getByText('Comparing with your usual…')).toBeInTheDocument();
  await screen.findByText((_, element) => element?.getAttribute('role') === 'status' && !element.textContent?.includes('Comparing'));
  expect(screen.getByText('100%')).toBeInTheDocument();
  expect(screen.queryByText(/usual|history|previous|unavailable/i)).toBeNull();
});

describe('games', () => {
  const ladder: PracticeSession = {
    ...session([at(10, 5, 5), at(15, 4, 5), at(20, 4, 5), at(25, 2, 5), at(20, 3, 5), at(20, 4, 5)]), mode: 'ladder', gamePoints: 54,
  };
  const pressure: PracticeSession = {
    ...session('101111100101011101'.split('').map((made, index) => at([15, 25, 20][index % 3], Number(made), 1))),
    mode: 'pressure_18', gamePoints: 12,
  };
  const showGame = (game: PracticeSession, reply: Promise<Response>) =>
    render(<SessionSummary session={game} practiceFetch={jest.fn().mockReturnValue(reply)} />);
  const bests = (...rows: [PracticeSession['mode'], number, number][]) =>
    Promise.resolve(response({ bests: rows.map(([mode, rulesVersion, gamePoints]) => ({ mode, rulesVersion, gamePoints })) }));

  it('shows a Ladder score with the best for the same mode and rules', async () => {
    showGame(ladder, bests(['pressure_18', 1, 18], ['ladder', 2, 90], ['ladder', 1, 61]));
    expect(screen.getByText('Checking best…')).toBeInTheDocument();
    expect(await screen.findByText('Best 61 pts')).toBeInTheDocument();
    expect(screen.getByText('54 pts')).toBeInTheDocument();
    expect(screen.getByText('22 of 30 made')).toBeInTheDocument();
    expect(screen.getByText('Reached 25 ft')).toBeInTheDocument();
    expect(screen.getByText('Set 4: 25 ft, 2 of 5, 8 points')).toBeInTheDocument();
  });

  it.each([[14, '2 pts behind'], [13, '1 pt behind']])('shows how far Pressure 18 is behind a best of %i', async (best, gap) => {
    showGame(pressure, bests(['pressure_18', 1, best]));
    expect(screen.queryByText(/behind/)).toBeNull();
    expect(await screen.findByText(gap)).toBeInTheDocument();
    expect(screen.getByText(`Best ${best} pts`)).toBeInTheDocument();
    expect(screen.getByText('12 pts')).toBeInTheDocument();
    expect(screen.getByText('12 of 18 made')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: /Round by round/ })).toBeInTheDocument();
    expect(screen.queryByText(/^Reached/)).toBeNull();
  });

  it.each([['Ladder', ladder], ['Pressure 18', pressure]])('celebrates a best %s score, ties included', async (_, game) => {
    showGame(game, bests([game.mode, 1, game.gamePoints!]));
    expect(await screen.findByText('Your best score')).toBeInTheDocument();
    expect(screen.queryByText(/behind/)).toBeNull();
  });

  it.each([
    ['fails', Promise.resolve(response(null, 500))],
    ['has no matching score', bests(['ladder', 2, 90])],
  ])('keeps the score and grid when the best lookup %s', async (_, reply) => {
    showGame(ladder, reply);
    expect(await screen.findByText('Best unavailable')).toBeInTheDocument();
    expect(screen.getByText('54 pts')).toBeInTheDocument();
    expect(screen.getByText('Your climb')).toBeInTheDocument();
  });

  it.each([
    ['unknown rules', { rulesVersion: 2 }],
    ['an incomplete set list', { sets: ladder.sets.slice(0, 5) }],
  ])('shows the score and plain rows for %s', async (_, change) => {
    showGame({ ...ladder, ...change }, bests(['ladder', 1, 61], ['ladder', 2, 61]));
    expect(await screen.findByText('Best 61 pts')).toBeInTheDocument();
    expect(screen.getByText('54 pts')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Recorded sets' })).toBeInTheDocument();
    expect(screen.queryByText('Your climb')).toBeNull();
    expect(screen.queryByText(/^Reached/)).toBeNull();
  });

  it.each([
    ['Ladder', ladder, 'Reached 25 ft'],
    ['Pressure 18', pressure, '2 pts behind'],
  ])('shows a finished %s on the practice page and in History', async (name, game, detail) => {
    const originalFetch = global.fetch;
    const { sets, ...row } = game;
    global.fetch = (async (url: string, init: RequestInit) => {
      if (url.startsWith('/api/practice/stats')) return bests([game.mode, 1, game.gamePoints! + 2]);
      if (url === '/api/practice/sessions') return response({ sessions: [{ ...row, makes: 0, attempts: 0 }], nextCursor: null });
      if (url === '/api/practice/current') return response({ ...game, finishedAt: null, gamePoints: null });
      return response(init.method === 'PATCH' || url.endsWith(game.id) ? { ...row, sets } : null);
    }) as typeof fetch;
    try {
      const user = userEvent.setup();
      render(<PracticePage />);
      for (const button of ['Resume', 'Finish', 'Finish session']) await user.click(await screen.findByRole('button', { name: button }));
      expect(await screen.findByText(detail)).toBeInTheDocument();
      expect(screen.getByText('Session saved')).toBeInTheDocument();
      expect(screen.queryByRole('list', { name: 'Recorded sets' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Play again' })).toBeEnabled();
      await user.click(screen.getByRole('tab', { name: 'History' }));
      expect(screen.queryByText(detail)).toBeNull();
      await user.click(await screen.findByRole('button', { name: new RegExp(name) }));
      expect(await screen.findByText(detail)).toBeInTheDocument();
      expect(screen.getByText(`${game.gamePoints} pts`)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
    } finally {
      global.fetch = originalFetch;
    }
  });
});

describe('on the practice page', () => {
  const originalFetch = global.fetch;
  const usual = jest.fn();
  beforeEach(async () => {
    const draft = { ...session([at(15, 4, 5)]), finishedAt: null };
    usual.mockReset();
    global.fetch = (async (url: string, init: RequestInit) => {
      if (url.endsWith('/usual')) return usual(url, init);
      if (url === '/api/practice/sessions') return response({ sessions: [], nextCursor: null });
      return response(init.method === 'PATCH' ? session(draft.sets) : draft);
    }) as typeof fetch;
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });
  async function finish() {
    const user = userEvent.setup();
    render(<PracticePage />);
    for (const name of ['Resume', 'Finish', 'Finish session']) await user.click(await screen.findByRole('button', { name }));
    return user;
  }

  it('keeps the score and buttons usable when the comparison fails', async () => {
    usual.mockResolvedValue(response(null, 500));
    await finish();
    expect(await screen.findByText('Comparison unavailable.')).toBeInTheDocument();
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Practice again' })).toBeEnabled();
  });

  it('asks for sign-in when the session expires', async () => {
    usual.mockResolvedValue(response(null, 401));
    await finish();
    expect(await screen.findByRole('link', { name: 'Sign in to practice' })).toBeInTheDocument();
    expect(screen.queryByText('80%')).toBeNull();
  });

  it('stops an open comparison on leaving and compares again on return', async () => {
    usual.mockImplementationOnce(() => new Promise(() => {}));
    usual.mockResolvedValueOnce(response({ distances: [at(15, 5, 10)] }));
    const user = await finish();
    expect(await screen.findByText('Comparing with your usual…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Practice again' })).toBeEnabled();
    await user.click(screen.getByRole('tab', { name: 'History' }));
    expect(usual.mock.calls[0][1].signal.aborted).toBe(true);
    await user.click(screen.getByRole('tab', { name: 'Practice' }));
    expect(await screen.findByText('Better than usual')).toBeInTheDocument();
  });
});
