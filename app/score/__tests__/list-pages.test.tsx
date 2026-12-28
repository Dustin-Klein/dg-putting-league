import { useSyncExternalStore } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MatchesPage from '../matches/page';
import QualificationPage from '../qualification/page';
import PlayerQualificationPage from '../qualification/[eventPlayerId]/page';
import { IDENTITY_GRACE_MS } from '@/lib/hooks/use-identity-grace';
import type { MyPlayer } from '@/lib/hooks/use-my-player';
import { readScoringSession, rememberScoringSession } from '@/lib/utils/scoring-session';

const router = { push: jest.fn(), replace: jest.fn() };
jest.mock('next/navigation', () => ({
  useRouter: () => router,
  useParams: () => ({ eventPlayerId: 'p1' }),
}));

type Identity = Pick<MyPlayer, 'player' | 'loading'>;
const signedOut: Identity = { player: null, loading: false };
const mockIdentity = { current: signedOut, listeners: new Set<() => void>(), refresh: jest.fn() };
jest.mock('@/lib/hooks/use-my-player', () => ({
  useMyPlayer: () => {
    const identity = useSyncExternalStore(
      (listener) => {
        mockIdentity.listeners.add(listener);
        return () => mockIdentity.listeners.delete(listener);
      },
      () => mockIdentity.current
    );
    return { ...identity, refresh: mockIdentity.refresh };
  },
}));
const linked = (id: string): Identity => ({ player: { id, player_number: 1, full_name: id }, loading: false });
const setIdentity = (identity: Identity) => act(() => {
  mockIdentity.current = identity;
  mockIdentity.listeners.forEach((listener) => listener());
});

const event = { id: 'e1', event_date: '2026-12-24', location: 'Club Hall', bracket_frame_count: 5 };
const fetchMock = jest.fn();
const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

describe('scoring list pages', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    mockIdentity.current = signedOut;
    localStorage.clear();
    sessionStorage.clear();
    global.fetch = fetchMock;
    rememberScoringSession({ code: 'MAIN01', location: 'Club Hall', eventDate: '2026-12-24' });
    // A new tab only has the remembered code.
    sessionStorage.clear();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it.each([
    ['matches', MatchesPage, { mode: 'bracket', event, matches: [], lanes: [] }],
    ['qualification', QualificationPage, { mode: 'qualification', event, players: [] }],
  ])('shows the code on the %s page and forgets it', async (_name, Page, data) => {
    fetchMock.mockResolvedValue(reply(data));
    render(<Page />);

    expect(await screen.findByText('Code MAIN01 · Club Hall · December 24, 2026')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Change event' }));

    expect(router.replace).toHaveBeenCalledWith('/score');
    expect(router.push).not.toHaveBeenCalled();
    expect(readScoringSession()).toBeNull();
  });

  it.each([
    ['matches', MatchesPage, 'Back to Access Code'],
    ['qualification', QualificationPage, 'Back to Access Code'],
    ['player', PlayerQualificationPage, 'Change event'],
  ])('forgets the code from the %s error screen', async (_name, Page, button) => {
    fetchMock.mockResolvedValue(reply({ error: 'Invalid access code' }, 404));
    render(<Page />);

    await userEvent.click(await screen.findByRole('button', { name: button }));

    expect(router.replace).toHaveBeenCalledWith('/score');
    expect(router.push).not.toHaveBeenCalled();
    expect(readScoringSession()).toBeNull();
  });

  it.each([
    ['matches', MatchesPage, { mode: 'qualification', event, players: [] }, '/score/qualification', 'Loading matches...'],
    ['qualification', QualificationPage, { mode: 'bracket', event, matches: [], lanes: [] }, '/score/matches', 'Loading players...'],
  ])('leaves the %s page when the event is in the other mode', async (_name, Page, data, destination, loading) => {
    fetchMock.mockResolvedValue(reply(data));
    render(<Page />);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(destination));
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByText(loading)).toBeInTheDocument();
  });

  it.each([
    ['matches', MatchesPage],
    ['qualification', QualificationPage],
    ['player', PlayerQualificationPage],
  ])('replaces the %s page with the code page when no code is remembered', (_name, Page) => {
    localStorage.clear();
    render(<Page />);

    expect(router.replace).toHaveBeenCalledWith('/score');
    expect(router.push).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('your match on the score page', () => {
  const originalFetch = global.fetch;
  const lanes = [1, 2, 3].map((n) => ({ id: `lane${n}`, label: `Lane ${n}` }));
  const team = (name: string) => ({
    id: `team-${name}`,
    seed: 1,
    pool_combo: `Team ${name}`,
    players: [{
      event_player_id: `ep-${name}`, player_id: name, slot: 1, pool: null, zone: null,
      putt_distance_ft: 20, full_name: name, nickname: null,
    }],
  });
  const match = (n: number, one: string, two: string) => ({
    id: n, round_id: 1, number: n, status: n === 1 ? 3 : 2, lane_id: `lane${n}`, lane_label: `Lane ${n}`,
    team_one: team(one), team_two: team(two), team_one_score: 0, team_two_score: 0, frames: [],
  });
  const all = [match(1, 'ann', 'bob'), match(2, 'cat', 'dan')];
  const data = (matches = all, eventId = 'e1') => ({
    mode: 'bracket', event: { ...event, id: eventId }, matches, lanes,
  });
  const listed = () => screen.queryAllByText(/^Team /).map((node) => node.textContent);
  const everyone = ['Team ann', 'Team bob', 'Team cat', 'Team dan'];
  const flush = (ms = 0) => act(() => jest.advanceTimersByTimeAsync(ms));
  const open = async () => {
    const view = render(<MatchesPage />);
    await flush();
    return view;
  };
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    mockIdentity.current = signedOut;
    fetchMock.mockReset().mockImplementation(async () => reply(data()));
    global.fetch = fetchMock;
    rememberScoringSession({ code: 'MAIN01', location: 'Club Hall', eventDate: '2026-12-24' });
  });

  afterEach(() => {
    jest.useRealTimers();
    global.fetch = originalFetch;
  });

  const expectNotPersonalized = () => {
    expect(screen.getByRole('heading', { name: 'Matches on the lanes' })).toBeInTheDocument();
    expect(screen.queryByText(/your match|my match|are yours|show all matches/i)).not.toBeInTheDocument();
  };

  it('shows only your match, and remembers the choice to show all', async () => {
    mockIdentity.current = linked('cat');
    const first = await open();
    expect(screen.getByRole('heading', { name: 'Your match' })).toBeInTheDocument();
    expect(listed()).toEqual(['Team cat', 'Team dan']);

    click('Show all matches');
    expect(listed()).toEqual(everyone);
    expect(screen.getAllByText('Your match')).toHaveLength(1);
    first.unmount();

    const second = await open();
    expect(listed()).toEqual(everyone);
    click('Show only my match');
    expect(listed()).toEqual(['Team cat', 'Team dan']);
    second.unmount();

    await open();
    expect(listed()).toEqual(['Team cat', 'Team dan']);
  });

  it('does not carry "show all" over to another player or event', async () => {
    mockIdentity.current = linked('cat');
    const first = await open();
    click('Show all matches');
    first.unmount();

    mockIdentity.current = linked('ann');
    const second = await open();
    expect(listed()).toEqual(['Team ann', 'Team bob']);
    second.unmount();

    mockIdentity.current = linked('cat');
    fetchMock.mockImplementation(async () => reply(data(all, 'e2')));
    await open();
    expect(listed()).toEqual(['Team cat', 'Team dan']);
  });

  it('leaves the page alone for a viewer with no linked player', async () => {
    await open();
    expect(listed()).toEqual(everyone);
    expectNotPersonalized();
  });

  it('shows every match after the wait, and a late answer moves nothing', async () => {
    mockIdentity.current = { player: null, loading: true };
    await open();
    await flush(IDENTITY_GRACE_MS - 1);
    expect(screen.getByText('Loading matches...')).toBeInTheDocument();
    await flush(1);
    expect(listed()).toEqual(everyone);
    expectNotPersonalized();

    setIdentity(linked('cat'));
    expect(listed()).toEqual(everyone);
    expect(screen.getByRole('heading', { name: 'Matches on the lanes' })).toBeInTheDocument();
    expect(screen.getByText('Your match')).toBeInTheDocument();
    click('Show only my match');
    expect(listed()).toEqual(['Team cat', 'Team dan']);
  });

  it('stops waiting as soon as the viewer is known', async () => {
    mockIdentity.current = { player: null, loading: true };
    await open();
    expect(screen.getByText('Loading matches...')).toBeInTheDocument();
    setIdentity(linked('cat'));
    expect(listed()).toEqual(['Team cat', 'Team dan']);
  });

  it('shows an access code error without waiting', async () => {
    mockIdentity.current = { player: null, loading: true };
    fetchMock.mockImplementation(async () => reply({ error: 'Invalid access code' }, 404));
    await open();
    expect(screen.getByText('Invalid access code')).toBeInTheDocument();
  });

  it('keeps the list on screen while refreshing matches and identity', async () => {
    mockIdentity.current = linked('cat');
    await open();
    let answer: (value: unknown) => void = () => {};
    fetchMock.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    click('Refresh');
    setIdentity({ ...linked('cat'), loading: true });
    expect(mockIdentity.refresh).toHaveBeenCalledTimes(1);
    await flush(2000);
    expect(listed()).toEqual(['Team cat', 'Team dan']);

    answer(reply(data([match(1, 'ann', 'bob'), match(3, 'cat', 'eve')])));
    await flush();
    await flush(IDENTITY_GRACE_MS - 1);
    expect(listed()).toEqual(['Team cat', 'Team dan']);
    await flush(1);
    expect(listed()).toEqual(['Team cat', 'Team eve']);
  });

  it('ignores the answer to an earlier refresh', async () => {
    await open();
    const answers: ((value: unknown) => void)[] = [];
    fetchMock.mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
    click('Refresh');
    click('Refresh');
    answers[1](reply(data([match(3, 'cat', 'eve')])));
    await flush();
    answers[0](reply({ error: 'Too late' }, 500));
    await flush();
    expect(listed()).toEqual(['Team cat', 'Team eve']);
  });

  it.each([
    ['unlinks', signedOut],
    ['changes', linked('ann')],
  ])('shows every match when the player %s, and does not filter again by itself', async (_name, next) => {
    mockIdentity.current = linked('cat');
    await open();
    setIdentity(next);
    expect(listed()).toEqual(everyone);
    setIdentity(linked('cat'));
    expect(listed()).toEqual(everyone);
  });

  it('says so when none of the listed matches are yours', async () => {
    mockIdentity.current = linked('zed');
    await open();
    expect(listed()).toEqual(everyone);
    expect(screen.getByText('None of these matches are yours right now.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /my match|all matches/ })).not.toBeInTheDocument();
  });

  it('keeps the usual message when no match is listed', async () => {
    mockIdentity.current = linked('zed');
    fetchMock.mockImplementation(async () => reply(data([])));
    await open();
    expect(screen.getByText(/No matches available for scoring right now/)).toBeInTheDocument();
    expect(screen.queryByText(/are yours/)).not.toBeInTheDocument();
  });

  it('offers no button when yours is the only match', async () => {
    mockIdentity.current = linked('ann');
    fetchMock.mockImplementation(async () => reply(data([all[0]])));
    await open();
    expect(listed()).toEqual(['Team ann', 'Team bob']);
    expect(screen.queryByRole('button', { name: /my match|all matches/ })).not.toBeInTheDocument();
  });

  it('opens your match on another lane without changing the lane this device scores', async () => {
    localStorage.setItem('scoring_device_lane', 'lane1');
    mockIdentity.current = { player: null, loading: true };
    const first = await open();
    expect(listed()).toEqual(['Team ann', 'Team bob']);
    expect(router.push).toHaveBeenCalledWith('/score/match/1');

    setIdentity(linked('cat'));
    expect(listed()).toEqual(['Team ann', 'Team bob']);
    expect(screen.getByText('Your match is on Lane 2')).toBeInTheDocument();
    click('Open my match');
    expect(router.push).toHaveBeenLastCalledWith('/score/match/2');
    expect(localStorage.getItem('scoring_device_lane')).toBe('lane1');
    first.unmount();

    router.push.mockClear();
    await open();
    expect(screen.getByRole('heading', { name: 'Matches on Lane 1' })).toBeInTheDocument();
    expect(listed()).toEqual(['Team ann', 'Team bob']);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('shows only your match when you go back to all lanes', async () => {
    Element.prototype.scrollIntoView = jest.fn();
    localStorage.setItem('scoring_device_lane', 'lane1');
    mockIdentity.current = { player: null, loading: true };
    await open();
    setIdentity(linked('cat'));

    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('option', { name: 'All lanes' }), { key: 'Enter' });
    expect(screen.getByText('Your match')).toBeInTheDocument();
    expect(listed()).toEqual(['Team cat', 'Team dan']);
  });
});
