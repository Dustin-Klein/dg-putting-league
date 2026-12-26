import { fireEvent, render, screen, within } from '@testing-library/react';
import type { LaneBoard as LaneBoardData, LaneBoardLane } from '@/lib/types/lane-board';
import { LaneBoard } from '../lane-board';

const lane = (number: number, extra: Partial<LaneBoardLane> = {}): LaneBoardLane => ({
  id: `lane-${number}`, label: `Lane ${number}`, maintenance: false, lent: null, match: null, ...extra,
});
const refresh = jest.fn();
function show(board: Partial<LaneBoardData> | null, failed = false) {
  render(
    <LaneBoard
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

    it('names the first two matches of one event', () => {
      show({ lanes: [lane(1)], on_deck: [{ event: 'main', position: 1, teams: doubles }, { event: 'main', position: 2, teams: singles }] });
      expect(upNext()).toEqual(['On deckPike & DaltonvsFarrell & Jensen', 'In the holeDrew LangvsMax Boyd']);
    });

    it('labels the second chance entry while both events are in play', () => {
      show({
        partner_event_id: 'partner', lanes: [lane(1)],
        on_deck: [{ event: 'main', position: 1, teams: doubles }, { event: 'second_chance', position: 1, teams: singles }],
      });
      expect(upNext()).toEqual(['On deckPike & DaltonvsFarrell & Jensen', 'Second chance on deckDrew LangvsMax Boyd']);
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
});
