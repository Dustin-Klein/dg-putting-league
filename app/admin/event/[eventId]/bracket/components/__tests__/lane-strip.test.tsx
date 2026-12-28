import { act, render, screen, within } from '@testing-library/react';
import type { LaneBoardLane, LaneBoardMatch } from '@/lib/types/lane-board';
import { WideLanes } from '../lane-strip';

const match = (id: number, extra: Partial<LaneBoardMatch> = {}): LaneBoardMatch => ({
  id, event: 'main', status: 'playing', round_name: '', regulation_frames: 3, frames: [],
  sides: [{ score: id, players: [{ id: `a${id}`, player_id: `pa${id}`, name: 'Avery Lund' }] }, { score: null, players: [{ id: `b${id}`, player_id: `pb${id}`, name: 'Casey Nguyen' }] }],
  ...extra,
});
const lane = (number: number, extra: Partial<LaneBoardLane> = {}): LaneBoardLane => ({
  id: `lane-${number}`, label: `Lane ${number}`, maintenance: false, lent: null, match: null, ...extra,
});
const live = (count: number) => Array.from({ length: count }, (_, index) => lane(index + 1, { match: match(index + 1) }));
const strip = () => within(screen.getByRole('list', { name: 'Lanes' })).getAllByRole('listitem').map((item) => item.textContent);
const shown = () => screen.getAllByRole('heading').map((heading) => heading.textContent!.replace('Lane ', '')).join();
const wait = (seconds: number) => act(() => { jest.advanceTimersByTime(seconds * 1000); });

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('WideLanes', () => {
  it('shows four lanes side by side without a strip or paging', () => {
    render(<WideLanes lanes={live(4)} />);
    expect(screen.queryByRole('list', { name: 'Scorecards' })).not.toBeInTheDocument();
    wait(60);
    expect(shown()).toBe('1,2,3,4');
  });

  it('sums up every lane in the strip and gives only those with a match a scorecard', () => {
    render(
      <WideLanes
        lanes={[
          lane(1, { match: match(1) }), lane(2, { match: match(2, { status: 'called' }) }), lane(3), lane(4, { maintenance: true }),
          lane(5, { lent: 'now' }), lane(6, { match: match(6, { event: 'second_chance' }) }),
        ]}
      />
    );
    expect(strip()).toEqual([
      'Lane 1 11–0', 'Lane 2 2Called', 'Lane 3 3Open', 'Lane 4 4Maintenance', 'Lane 5 5Second chance', 'Lane 6 6Second chance 6–0',
    ]);
    expect(shown()).toBe('1,2,6');
  });

  it('changes scorecards every 15 seconds while the strip keeps every total', () => {
    render(<WideLanes lanes={live(9)} />);
    expect(shown()).toBe('1,2,3,4');
    const pages = [1, 2, 3, 4].map(() => {
      wait(15);
      expect(strip()).toHaveLength(9);
      expect(strip()[8]).toContain('9–0');
      return shown();
    });
    expect(pages).toEqual(['5,6,7,8', '6,7,8,9', '1,2,3,4', '5,6,7,8']);
  });

  it('keeps its page and its timing when the board updates', () => {
    const { rerender } = render(<WideLanes lanes={live(8)} />);
    wait(15);
    wait(10);
    rerender(<WideLanes lanes={live(8)} />);
    expect(shown()).toBe('5,6,7,8');
    wait(5);
    expect(shown()).toBe('1,2,3,4');
  });

  it('moves to the last page left when its own disappears, and carries on from there', () => {
    const { rerender } = render(<WideLanes lanes={live(12)} />);
    wait(30);
    expect(shown()).toBe('9,10,11,12');
    const ended = (count: number) => live(12).map((item, index) => (index < count ? item : { ...item, match: null }));
    rerender(<WideLanes lanes={ended(8)} />);
    expect(shown()).toBe('5,6,7,8');
    wait(15);
    expect(shown()).toBe('1,2,3,4');
    rerender(<WideLanes lanes={ended(3)} />);
    wait(15);
    expect(shown()).toBe('1,2,3');
  });

  it('says so when no lane has a match', () => {
    render(<WideLanes lanes={[1, 2, 3, 4, 5].map((number) => lane(number))} />);
    expect(strip()).toHaveLength(5);
    expect(screen.getByText('No matches on the lanes')).toBeInTheDocument();
  });
});
