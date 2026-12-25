import { fireEvent, render, screen, within } from '@testing-library/react';
import type { LaneBoard as LaneBoardData, LaneBoardLane, LaneBoardMatch } from '@/lib/types/lane-board';
import { LaneBoard } from '../lane-board';

const match = (extra: Partial<LaneBoardMatch> = {}): LaneBoardMatch => ({
  id: 1, event: 'main', status: 'playing', round_name: 'WB Final', regulation_frames: 5, frames: [],
  sides: [
    { score: 12, players: [{ id: 'a', name: 'Avery Lund' }, { id: 'b', name: 'Emery Walsh' }] },
    { score: 9, players: [{ id: 'c', name: 'Casey Nguyen' }] },
  ],
  ...extra,
});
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
const cards = () => screen.getAllByRole('listitem').map((card) => card.textContent);

describe('LaneBoard', () => {
  it('shows the state, names and totals of every lane', () => {
    show({
      lanes: [
        lane(1, { match: match() }),
        lane(2, { match: match({ status: 'called', event: 'second_chance' }) }),
        lane(3),
        lane(4, { maintenance: true }),
        lane(5, { lent: 'now' }),
      ],
    });
    expect(cards()).toEqual([
      'Lane 1PlayingAvery LundEmery Walsh12Casey Nguyen9',
      'Lane 2Head to lane 2Second chanceAvery LundEmery Walsh–Casey Nguyen–',
      'Lane 3Open',
      'Lane 4Maintenance',
      'Lane 5OpenSecond chance',
    ]);
  });

  it('shows a side that is not known yet, and no score as 0 once playing', () => {
    show({ lanes: [lane(1, { match: match({ sides: [{ score: null, players: [] }, { score: null, players: [] }] }) })] });
    expect(cards()).toEqual(['Lane 1PlayingTBD0TBD0']);
  });

  it('offers a retry only when there is no board to keep', () => {
    show(null, true);
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps the last board after a failed refresh', () => {
    show({ lanes: [lane(1)] }, true);
    expect(cards()).toEqual(['Lane 1Open']);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says so while loading and when there are no lanes', () => {
    show(null);
    expect(screen.getByRole('status', { name: 'Loading lanes' })).toBeInTheDocument();
    show({});
    expect(screen.getByText('No lanes in play')).toBeInTheDocument();
  });
});
