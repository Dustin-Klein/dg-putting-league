import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MatchScoringPage from '../page';
import { MatchStatus } from '@/lib/types/bracket';

const router = { push: jest.fn(), replace: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => router }));

let onFrameChange: () => void = () => {};
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const channel = {
      on: (_type: string, _filter: object, callback: () => void) => {
        onFrameChange = callback;
        return channel;
      },
      subscribe: () => channel,
    };
    return { channel: () => channel, removeChannel: jest.fn() };
  },
}));

const team = (n: number) => ({
  id: `team-${n}`,
  seed: n,
  pool_combo: '',
  players: [{ event_player_id: `p${n}`, slot: 1, pool: null, full_name: `Player ${n}`, nickname: null }],
});

const frame = (frameNumber: number, putts: [number, number]) => ({
  id: `f${frameNumber}`,
  frame_number: frameNumber,
  is_overtime: false,
  results: putts.map((made, i) => ({
    id: `r${frameNumber}-${i}`,
    event_player_id: `p${i + 1}`,
    putts_made: made,
    points_earned: made,
  })),
});

const baseMatch = {
  id: 1,
  bracket_match_id: 1,
  round_name: 'Round 1',
  status: MatchStatus.Ready,
  lane_label: 'Lane 1',
  team_one: team(1),
  team_two: team(2),
  team_one_score: 0,
  team_two_score: 0,
  frames: [] as ReturnType<typeof frame>[],
  bonus_point_enabled: false,
  bracket_frame_count: 2,
};

const reply = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;

type Handler = () => Response | Promise<Response>;
let load: Handler;
let start: Handler;
let save: Handler;
let complete: Handler;

const fetchMock = jest.fn(async (_url: string, init: RequestInit) => {
  if (init.method === 'POST') return load();
  if (init.method === 'PUT') return save();
  return JSON.parse(String(init.body)).action === 'start' ? start() : complete();
});

async function openMatch() {
  const user = userEvent.setup();
  await act(async () => {
    render(<MatchScoringPage params={Promise.resolve({ matchId: '1' })} />);
  });
  await screen.findByRole('button', { name: /begin scoring|resume scoring/i });
  return user;
}

async function openFirstFrame() {
  const user = await openMatch();
  await user.click(screen.getByRole('button', { name: /begin scoring/i }));
  await user.click((await screen.findAllByRole('radio', { name: /^3 putts made/ }))[0]);
  await user.click(screen.getAllByRole('radio', { name: /^1 putts made/ })[1]);
  return user;
}

const currentFrame = () => screen.getByRole('button', { current: 'step' });

describe('MatchScoringPage errors', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    sessionStorage.setItem('scoring_access_code', 'code');
    global.fetch = fetchMock as unknown as typeof fetch;
    load = () => reply(baseMatch);
    start = () => reply({ ok: true });
    save = () => reply({ ...baseMatch, status: MatchStatus.Running, frames: [frame(1, [3, 1])] });
    complete = () => reply({});
  });

  afterEach(() => {
    global.fetch = originalFetch;
    sessionStorage.clear();
  });

  it('stays on the start screen with the server message when the match cannot start', async () => {
    start = () => reply({ error: 'Match has no lane assigned' }, 400);
    const user = await openMatch();

    await user.click(screen.getByRole('button', { name: /begin scoring/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Match has no lane assigned');
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();

    start = () => reply({ ok: true });
    await user.click(screen.getByRole('button', { name: /begin scoring/i }));

    expect(await screen.findAllByRole('radiogroup')).toHaveLength(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('waits for the start request before opening the first frame', async () => {
    let finish: (response: Response) => void = () => {};
    start = () => new Promise((resolve) => { finish = resolve; });
    const user = await openMatch();

    await user.click(screen.getByRole('button', { name: /begin scoring/i }));
    expect(screen.getByRole('button', { name: /begin scoring/i })).toBeDisabled();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();

    await act(async () => finish(reply({ ok: true })));
    expect(screen.getAllByRole('radiogroup')).toHaveLength(2);
  });

  it('keeps the frame, its scores and a link to the matches when the match is already completed', async () => {
    save = () => reply({ error: 'Match is already completed' }, 400);
    const user = await openFirstFrame();

    await user.click(screen.getByRole('button', { name: /next frame/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Match is already completed');
    expect(screen.getByRole('link', { name: 'Back to matches' })).toHaveAttribute('href', '/score/matches');
    expect(currentFrame()).toHaveAccessibleName(/go to frame 1/i);
    expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(2);
  });

  it('shows a readable message when the request never reaches the server, then clears it on a retry', async () => {
    const succeed = save;
    save = () => { throw new TypeError('Load failed'); };
    const user = await openFirstFrame();

    await user.click(screen.getByRole('button', { name: /go to frame 2/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't confirm the save. Check the scores and try again.");
    expect(screen.queryByRole('link', { name: 'Back to matches' })).not.toBeInTheDocument();
    expect(currentFrame()).toHaveAccessibleName(/go to frame 1/i);

    save = succeed;
    await user.click(screen.getByRole('button', { name: /next frame/i }));
    await waitFor(() => expect(currentFrame()).toHaveAccessibleName(/go to frame 2/i));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps a failed background refresh out of the save banner and recovers on the next one', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    const user = await openFirstFrame();
    load = () => { throw new TypeError('Failed to fetch'); };
    act(() => onFrameChange());
    await waitFor(() => expect(consoleError).toHaveBeenCalledWith('Failed to load match:', expect.any(TypeError)));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /next frame/i }));
    await waitFor(() => expect(currentFrame()).toHaveAccessibleName(/go to frame 2/i));

    load = () => reply({ ...baseMatch, round_name: 'Refreshed round' });
    act(() => onFrameChange());
    expect(await screen.findByText('Refreshed round')).toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('shows a lane assigned after the match was opened', async () => {
    load = () => reply({ ...baseMatch, lane_label: null });
    const user = await openMatch();
    expect(screen.queryByText('Lane 1')).not.toBeInTheDocument();

    load = () => reply(baseMatch);
    await user.click(screen.getByRole('button', { name: /begin scoring/i }));

    expect(await screen.findByText('Lane 1')).toBeInTheDocument();
    expect(screen.getAllByRole('radiogroup')).toHaveLength(2);
  });

  it('starts scoring even if the reload after the start fails', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    const user = await openMatch();
    load = () => { throw new TypeError('Failed to fetch'); };

    await user.click(screen.getByRole('button', { name: /begin scoring/i }));
    await waitFor(() => expect(consoleError).toHaveBeenCalledWith('Failed to load match:', expect.any(TypeError)));

    expect(screen.getAllByRole('radiogroup')).toHaveLength(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('does not advance when a successful save has an unreadable reply', async () => {
    save = () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected end'); } }) as unknown as Response;
    const user = await openFirstFrame();

    await user.click(screen.getByRole('button', { name: /next frame/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't confirm the save. Check the scores and try again.");
    expect(currentFrame()).toHaveAccessibleName(/go to frame 1/i);
  });

  it('keeps a save error when another device triggers a refresh', async () => {
    save = () => reply({ error: 'Match is not ready for scoring' }, 400);
    const user = await openFirstFrame();
    await user.click(screen.getByRole('button', { name: /next frame/i }));
    await screen.findByRole('alert');

    load = () => reply({ ...baseMatch, round_name: 'Refreshed round' });
    act(() => onFrameChange());

    await screen.findByText('Refreshed round');
    expect(screen.getByRole('alert')).toHaveTextContent('Match is not ready for scoring');
  });

  it('says a start with no reply could not be confirmed', async () => {
    start = () => { throw new TypeError('Load failed'); };
    const user = await openMatch();

    await user.click(screen.getByRole('button', { name: /begin scoring/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't confirm the match started. Try again.");
  });

  it.each([
    ['a server message', () => reply({ error: 'Match is already completed' }, 400), 'Match is already completed'],
    [
      'an unreadable reply',
      () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('Unexpected token <'); } }) as unknown as Response,
      "Couldn't confirm the match was submitted. Try again.",
    ],
  ])('shows a failed submit on the review screen: %s', async (_name, response, message) => {
    load = () => reply({
      ...baseMatch,
      status: MatchStatus.Running,
      team_one_score: 6,
      team_two_score: 2,
      frames: [frame(1, [3, 1]), frame(2, [3, 1])],
    });
    complete = response;
    const user = await openMatch();

    await user.click(screen.getByRole('button', { name: /resume scoring/i }));
    await user.click(await screen.findByRole('button', { name: /review match/i }));
    await user.click(await screen.findByRole('button', { name: /submit match/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each([
    ['the server message', () => reply({ error: 'Match not found' }, 404), 'Match not found'],
    ['that the match is in another event', () => reply({ error: 'Forbidden' }, 403), "This match isn't part of the event you're scoring."],
    [
      'a readable message when offline',
      () => { throw new TypeError('Failed to fetch'); },
      "Couldn't load this match. Check your connection and try again.",
    ],
  ])('shows %s when the first load fails, then retries', async (_name, failure, message) => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    load = failure;
    await act(async () => {
      render(<MatchScoringPage params={Promise.resolve({ matchId: '1' })} />);
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    await user.click(screen.getByRole('button', { name: 'Back to matches' }));
    expect(router.push).toHaveBeenCalledWith('/score/matches');

    load = () => reply(baseMatch);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: /begin scoring/i })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('replaces itself with the code page when no code is remembered', async () => {
    sessionStorage.clear();
    localStorage.clear();
    await act(async () => {
      render(<MatchScoringPage params={Promise.resolve({ matchId: '1' })} />);
    });

    expect(router.replace).toHaveBeenCalledWith('/score');
    expect(router.push).not.toHaveBeenCalled();
  });
});
