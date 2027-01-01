import { fireEvent, render, screen, within } from '@testing-library/react';
import type { LaneBoard as LaneBoardData, LaneBoardLane, LaneBoardMatch } from '@/lib/types/lane-board';
import { LaneBoard } from '../lane-board';

const lane = (number: number, extra: Partial<LaneBoardLane> = {}): LaneBoardLane => ({
  id: `lane-${number}`, label: `Lane ${number}`, maintenance: false, lent: null, match: null, ...extra,
});
const player = (name: string) => ({ id: `entry-${name}`, player_id: name, name });
const match = (id: number, first: string[], second: string[], extra: Partial<LaneBoardMatch> = {}): LaneBoardMatch => ({
  id, event: 'main', status: 'playing', round_name: '', regulation_frames: 3, frames: [],
  sides: [{ score: 2, players: first.map(player) }, { score: 1, players: second.map(player) }], ...extra,
});
const refresh = jest.fn();
function show(board: Partial<LaneBoardData> | null, failed = false, myPlayerId?: string, linkPlayers = false) {
  return render(
    <LaneBoard
      linkPlayers={linkPlayers}
      myPlayerId={myPlayerId}
      board={board && {
        title: 'League', event: 'main', event_status: 'bracket', partner_event_id: null, lanes: [], on_deck: [], ...board,
      }}
      failed={failed}
      isRefreshing={false}
      refresh={refresh}
    />
  );
}
const lanes = () => screen.getAllByRole('heading').map((heading) => heading.textContent);
const upNext = () => within(screen.getByRole('list', { name: 'Up next' })).getAllByRole('listitem').map((item) => item.textContent);

let wide = true;
beforeEach(() => {
  wide = true;
  global.IntersectionObserver = class { observe() {} disconnect() {} } as unknown as typeof IntersectionObserver;
  window.matchMedia = jest.fn().mockImplementation(() => ({
    matches: wide, addEventListener: jest.fn(), removeEventListener: jest.fn(),
  }));
});

describe('LaneBoard', () => {
  it('shows every lane in the order given', () => {
    show({ lanes: [lane(1), lane(2, { maintenance: true })] });
    expect(lanes()).toEqual(['Lane 1', 'Lane 2']);
    expect(screen.queryByRole('list', { name: 'Up next' })).not.toBeInTheDocument();
  });

  it('shows one lane at a time on narrower screens, with what is up next', () => {
    wide = false;
    show({ lanes: [lane(1), lane(2)], on_deck: [{ event: 'main', position: 1, teams: [['Drew Lang'], ['Max Boyd']] }] });
    expect(window.matchMedia).toHaveBeenCalledWith('(min-width: 1200px)');
    expect(lanes()).toEqual(['Lane 1']);
    fireEvent.click(screen.getByRole('button', { name: /^Lane 2/ }));
    expect(lanes()).toEqual(['Lane 2']);
    expect(upNext()).toEqual(['On deckDrew LangvsMax Boyd']);
  });

  describe('up next', () => {
    const doubles: [string[], string[]] = [['Jordan Pike', 'Reese Dalton'], ['Nico Farrell', 'Val Jensen']];
    const singles: [string[], string[]] = [['Drew Lang'], ['Max Boyd']];

    it.each([true, false])('links each scorecard and queued player by slot (wide=%s)', (isWide) => {
      wide = isWide;
      const current = match(1, ['Alex Kim', 'Ted Park', 'Ray Li'], ['Sam Yu'], { status: isWide ? 'called' : 'playing' });
      current.sides.flatMap((side) => side.players).forEach((player, i) => { player.player_number = i + 1; });
      show({
        lanes: [lane(1, { match: current })],
        on_deck: [
          { event: 'main', position: 1, teams: doubles, player_numbers: [[5, 6], [7, 8]] },
          { event: 'main', position: 2, teams: singles, player_numbers: [[9], [10]] },
        ],
      }, false, 'Alex Kim', true);
      const names = ['Alex Kim', 'Ted Park', 'Ray Li', 'Sam Yu', ...(isWide ? doubles.flat() : ['Pike', 'Dalton', 'Farrell', 'Jensen']), 'Drew Lang', 'Max Boyd'];
      names.forEach((name, i) => expect(screen.getByRole('link', { name })).toHaveAttribute('href', `/player/${i + 1}`));
      expect(upNext()).toEqual([
        isWide ? 'On deckJordan Pike & Reese DaltonvsNico Farrell & Val Jensen' : 'On deckPike & DaltonvsFarrell & Jensen',
        'In the holeDrew LangvsMax Boyd',
      ]);
    });

    it('shortens doubles on the wide board only, keeping the full names for screen readers', () => {
      const short_teams: [string[], string[]] = [['J. Pike', 'R. Dalton'], ['N. Farrell', 'V. Jensen']];
      const board = {
        lanes: [lane(1)],
        on_deck: [{ event: 'main' as const, position: 1 as const, teams: doubles, short_teams, player_numbers: [[1, 2], [3, 4]] as [number[], number[]] }],
      };
      const view = show(board, false, undefined, true);
      [...doubles.flat()].forEach((name, i) => {
        const link = screen.getByRole('link', { name });
        expect(link).toHaveAttribute('href', `/player/${i + 1}`);
        expect(within(link).getByText(short_teams.flat()[i])).toHaveAttribute('aria-hidden', 'true');
        expect(within(link).getByTitle(name)).toBeInTheDocument();
      });
      view.unmount();
      wide = false;
      show(board);
      expect(upNext()).toEqual(['On deckPike & DaltonvsFarrell & Jensen']);
    });

    it('keeps TV boards and older payloads as plain names', () => {
      const current = match(1, ['Alex Kim'], ['Sam Yu']);
      const board = { lanes: [lane(1, { match: current })], on_deck: [{ event: 'main' as const, position: 1 as const, teams: singles }] };
      const view = show(board, false, undefined, true);
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
      view.unmount();
      current.sides[0].players[0].player_number = 1;
      show({ ...board, on_deck: [{ ...board.on_deck[0], player_numbers: [[2], [3]] }] });
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    it('names the first two matches of one event', () => {
      show({ lanes: [lane(1)], on_deck: [{ event: 'main', position: 1, teams: doubles }, { event: 'main', position: 2, teams: singles }] });
      expect(upNext()).toEqual(['On deckJordan Pike & Reese DaltonvsNico Farrell & Val Jensen', 'In the holeDrew LangvsMax Boyd']);
    });

    it('labels the second chance entry while both events are in play', () => {
      show({
        partner_event_id: 'partner', lanes: [lane(1)],
        on_deck: [{ event: 'main', position: 1, teams: doubles }, { event: 'second_chance', position: 1, teams: singles }],
      });
      expect(upNext()).toEqual(['On deckJordan Pike & Reese DaltonvsNico Farrell & Val Jensen', 'Second chance on deckDrew LangvsMax Boyd']);
    });

    it.each([
      ['main', 'completed', 'partner'],
      ['second_chance', 'bracket', null],
    ] as const)('needs no label from the %s page when only the second chance plays', (event, event_status, partner_event_id) => {
      show({ event, event_status, partner_event_id, lanes: [lane(1)], on_deck: [{ event: 'second_chance', position: 1, teams: singles }] });
      expect(upNext()).toEqual(['On deckDrew LangvsMax Boyd']);
    });
  });

  it('offers a retry only when there is no board to keep', () => {
    show(null, true);
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps the last board after a failed refresh', () => {
    show({ lanes: [lane(1)] }, true);
    expect(lanes()).toEqual(['Lane 1']);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says so while loading and when there are no lanes', () => {
    show(null);
    expect(screen.getByRole('status', { name: 'Loading lanes' })).toBeInTheDocument();
    show({});
    expect(screen.getByText('No lanes in play')).toBeInTheDocument();
  });

  describe('the viewer', () => {
    /** Names marked `You`, and lanes marked by the baskets. */
    const marked = () => ({
      names: screen.getAllByRole('columnheader').filter((cell) => cell.title && within(cell).queryByText('You')).map((cell) => cell.title),
      baskets: [...document.querySelectorAll('svg')]
        .filter((svg) => svg.nextElementSibling?.textContent === 'You ').map((svg) => svg.textContent),
    });
    const four = [
      lane(1, { match: match(1, ['Ann', 'Bob'], ['Cat', 'Dan']) }),
      lane(2, { match: match(2, ['Eve'], ['Me'], { event: 'second_chance', status: 'called' }) }),
      lane(3), lane(4, { maintenance: true }),
    ];

    it.each([
      ['side by side', four],
      ['in the strip', [...four, lane(5)]],
    ])('has their lane and name marked with lanes %s', (_, all) => {
      show({ lanes: all }, false, 'Me');
      expect(marked()).toEqual({ names: ['Me'], baskets: ['2'] });
    });

    it('has their lane button marked on a phone, which still opens on the first match', () => {
      wide = false;
      show({ lanes: four }, false, 'Me');
      expect(lanes()).toEqual(['Lane 1']);
      expect(marked()).toEqual({ names: [], baskets: ['2'] });
      fireEvent.click(screen.getByRole('button', { name: /^Lane 2.*You/ }));
      expect(marked()).toEqual({ names: ['Me'], baskets: ['2'] });
    });

    it('is marked on either side of a team listed one name per line', () => {
      const all = [lane(1, { match: match(1, ['Ann', 'Bob', 'Me'], ['Cat', 'Dan', 'Eve']) })];
      const { unmount } = show({ lanes: all }, false, 'Me');
      expect(marked()).toEqual({ names: ['Me'], baskets: ['1'] });
      unmount();
      show({ lanes: all }, false, 'Dan');
      expect(marked()).toEqual({ names: ['Dan'], baskets: ['1'] });
    });

    it.each([
      ['Ann', 'left-full'],
      ['Bob', 'right-full'],
    ])('has the tag of doubles partner %s on the free side of the name', (me, side) => {
      show({ lanes: four }, false, me);
      expect(marked()).toEqual({ names: [me], baskets: ['1'] });
      const tag = within(screen.getByTitle(me)).getByText('You');
      expect(tag).toHaveClass(side);
    });

    it('is not marked without a match or a linked player', () => {
      show({ lanes: four }, false, 'Zoe');
      show({ lanes: four });
      expect(screen.queryByText('You')).not.toBeInTheDocument();
    });
  });
});
