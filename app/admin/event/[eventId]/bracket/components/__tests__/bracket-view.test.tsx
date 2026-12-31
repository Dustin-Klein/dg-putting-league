import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Status } from 'brackets-model';
import type { MyPlayerClaim } from '@/lib/types/player-claim';
import type { BracketWithTeams } from '@/lib/types/bracket';
import PublicBracketPage from '@/app/event/[eventId]/bracket/page';
import { BracketView } from '../bracket-view';

const mockRefresh = jest.fn();
let mockPlayer: MyPlayerClaim['player'] | null;
let mockChange: () => void;
jest.mock('next/navigation', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('@/lib/hooks/use-my-player', () => ({
  useMyPlayer: () => ({ player: mockPlayer, loading: false, refresh: mockRefresh }),
}));
jest.mock('@/lib/supabase/client', () => {
  const channel = {
    on: (_: string, __: object, fire: () => void) => { mockChange = fire; return channel; },
    subscribe: () => channel,
  };
  return { createClient: () => ({ channel: () => channel, removeChannel: jest.fn() }) };
});

const SAM = { id: 'sam', player_number: 184, full_name: 'Sam Chains' };
const PLAYER_NUMBERS: Record<string, number> = { pat: 1, sam: 184, alex: 3, kim: 4, lee: 5, zoe: 6 };
const team = (seed: number, ...playerIds: string[]) => ({
  id: `team-${seed}`, seed, pool_combo: `Team ${seed}`,
  team_members: playerIds.map((player_id, i) => ({ slot: i + 1, event_player: { player_id, player: { full_name: player_id, player_number: PLAYER_NUMBERS[player_id] } } })),
});
const match = (id: number, opponent1: number | null, opponent2: number | null, status: Status) => ({
  id, stage_id: 1, group_id: 1, round_id: id > 2 ? 2 : 1, number: id > 2 ? 1 : id, child_count: 0, status,
  opponent1: { id: opponent1 }, opponent2: { id: opponent2 },
});
const bracketWith = (firstTeam = team(1, 'pat', 'sam')) => ({
  bracket: {
    stage: { id: 1, name: 'Main stage', type: 'double_elimination' },
    groups: [{ id: 1, stage_id: 1, number: 1 }],
    rounds: [1, 2].map(id => ({ id, stage_id: 1, group_id: 1, number: id })),
    matches: [
      match(1, 1, 2, Status.Completed), match(2, 3, 4, Status.Running), match(3, null, 1, Status.Waiting),
    ],
    participants: [],
  },
  teams: [], participantTeamMap: { 1: firstTeam, 2: team(2, 'alex'), 3: team(3, 'kim'), 4: team(4, 'lee') },
  lanes: [], laneMap: {}, eventStatus: 'bracket',
}) as unknown as BracketWithTeams;

let data: BracketWithTeams;
const fetchMock = jest.fn();
const yours = () => screen.queryAllByText('You').map(mark => mark.closest('[data-state]')!);
const matchNumbers = () => yours().map(card => /M\d/.exec(card.textContent!)![0]);

beforeEach(() => {
  sessionStorage.clear();
  mockRefresh.mockClear();
  mockPlayer = SAM;
  data = bracketWith();
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = jest.fn().mockReturnValue({
    matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn(),
  });
  fetchMock.mockReset().mockImplementation(async (url: string) => ({
    ok: true, status: 200, json: async () => (url.endsWith('/bracket') ? data : { signup: null }),
  }));
  global.fetch = fetchMock;
});

describe('BracketView', () => {
  it('marks the past and upcoming matches of any member of the team, on their side only', () => {
    render(<BracketView data={data} myPlayerId="sam" hideFinished={false} />);
    expect(matchNumbers()).toEqual(['M1', 'M3']);
    for (const card of yours()) {
      expect(card).toHaveClass('outline-foreground');
      expect(within(card as HTMLElement).getByText('You').parentElement).toHaveTextContent('Team 1');
    }
  });

  it.each([['nobody', undefined], ['a player outside the bracket', 'zoe']])('marks nothing for %s', (_, id) => {
    const { container } = render(<BracketView data={data} myPlayerId={id} hideFinished={false} />);
    expect(yours()).toEqual([]);
    expect(container.querySelector('.outline-foreground')).toBeNull();
  });

  it('has no player links unless asked, as on the admin bracket', () => {
    render(<BracketView data={data} hideFinished={false} onMatchClick={jest.fn()} />);
    expect(screen.queryAllByRole('link')).toEqual([]);
  });
});

describe('public bracket page', () => {
  const page = <PublicBracketPage params={Promise.resolve({ eventId: 'event-1' })} />;
  const openPage = async () => {
    const view = render(page);
    await screen.findByText('Main stage');
    return view;
  };

  it('highlights your matches', async () => {
    await openPage();
    expect(matchNumbers()).toEqual(['M1', 'M3']);
  });

  it.each([['signed out', null], ['not in this bracket', { ...SAM, id: 'zoe' }]])(
    'has no mark when %s', async (_, player) => {
      mockPlayer = player;
      await openPage();
      expect(yours()).toEqual([]);
      });

  it('adds the highlight when the player arrives after the bracket', async () => {
    mockPlayer = null;
    const { rerender } = await openPage();
    mockPlayer = SAM;
    rerender(<PublicBracketPage params={Promise.resolve({ eventId: 'event-1' })} />);
    await waitFor(() => expect(matchNumbers()).toEqual(['M1', 'M3']));
  });

  it('follows a substitution on the next bracket refresh', async () => {
    await openPage();
    data = bracketWith(team(1, 'pat', 'zoe'));
    act(() => mockChange());
    await waitFor(() => expect(yours()).toEqual([]), { timeout: 3000 });
  });

  it('reloads the player from Refresh and from Retry', async () => {
    await openPage();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(matchNumbers()).toEqual(['M1', 'M3']));
  });

  it('links every player to their page', async () => {
    await openPage();
    const hrefs = screen.getAllByRole('link').map(link => link.getAttribute('href'));
    expect(hrefs.filter(href => href?.startsWith('/player/'))).toEqual(
      ['/player/1', '/player/184', '/player/3', '/player/4', '/player/5', '/player/1', '/player/184']
    );
  });

  it('never marks or links players in the TV view', async () => {
    await openPage();
    fireEvent.click(screen.getByRole('button', { name: 'Present on TV' }));
    expect(await screen.findByRole('button', { name: 'Exit (Esc)' })).toBeInTheDocument();
    expect((await screen.findAllByText('Team 1')).length).toBeGreaterThan(0);
    expect(yours()).toEqual([]);
    expect(screen.queryAllByRole('link')).toEqual([]);
  });
});
