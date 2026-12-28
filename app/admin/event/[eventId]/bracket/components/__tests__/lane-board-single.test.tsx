import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { LaneBoardLane, LaneBoardMatch } from '@/lib/types/lane-board';
import { LaneBoardSingle } from '../lane-board-single';

const match = (id: number, extra: Partial<LaneBoardMatch> = {}): LaneBoardMatch => ({
  id, event: 'main', status: 'playing', round_name: `Round ${id}`, regulation_frames: 3, frames: [],
  sides: [{ score: 12, players: [{ id: `a${id}`, player_id: `pa${id}`, name: 'Avery Lund' }] }, { score: null, players: [{ id: `b${id}`, player_id: `pb${id}`, name: 'Casey Nguyen' }] }],
  ...extra,
});
const lane = (number: number, extra: Partial<LaneBoardLane> = {}): LaneBoardLane => ({
  id: `lane-${number}`, label: `Lane ${number}`, maintenance: false, lent: null, match: null, ...extra,
});
const buttons = () => within(screen.getByRole('group', { name: 'Lanes' })).getAllByRole('button');
const pressed = () => buttons().flatMap((button, index) => (button.getAttribute('aria-pressed') === 'true' ? [index + 1] : []));
const shown = () => screen.getByRole('heading').textContent;

let observed: Element[];
let report: (entries: { target: Element; intersectionRatio: number }[]) => void;
beforeEach(() => {
  observed = [];
  global.IntersectionObserver = class {
    constructor(callback: (entries: never) => void) { report = callback as typeof report; }
    observe(element: Element) { observed.push(element); }
    disconnect() { observed = []; }
  } as unknown as typeof IntersectionObserver;
});
/** Tells the board how much of its first and last lane is in view. */
const inView = (first: number, last: number) =>
  act(() => report([{ target: observed[0], intersectionRatio: first }, { target: observed[1], intersectionRatio: last }]));
const hints = () => screen.queryAllByTestId(/^more-lanes/).map((hint) => hint.dataset.testid!.replace('more-lanes-', ''));

describe('LaneBoardSingle', () => {
  it('starts on the first lane with a match, with its round name', () => {
    render(<LaneBoardSingle lanes={[lane(1), lane(2, { match: match(2) }), lane(3, { match: match(3) })]} />);
    expect(pressed()).toEqual([2]);
    expect(shown()).toBe('Lane 2');
    expect(screen.getByText('Round 2')).toBeInTheDocument();
    expect(screen.getAllByRole('table')).toHaveLength(1);
  });

  it('shows every frame, however many there are', () => {
    const frames = Array.from({ length: 13 }, (_, index) => ({ number: index + 1, overtime: index >= 10, scores: {} }));
    render(<LaneBoardSingle lanes={[lane(1, { match: match(1, { regulation_frames: 10, frames }) })]} />);
    expect(screen.getAllByRole('rowheader')).toHaveLength(13);
  });

  it('starts on the first lane when none has a match', () => {
    render(<LaneBoardSingle lanes={[lane(1), lane(2)]} />);
    expect(shown()).toBe('Lane 1');
  });

  it('says what every lane is doing', () => {
    render(
      <LaneBoardSingle
        lanes={[
          lane(1, { match: match(1) }), lane(2, { match: match(2, { status: 'called' }) }),
          lane(3, { match: match(3, { event: 'second_chance' }) }), lane(4), lane(5, { maintenance: true }),
        ]}
      />
    );
    expect(buttons().map((button) => button.textContent)).toEqual([
      'Lane 1 112–0', 'Lane 2 2Called', 'Lane 3 3Second chance 12–0', 'Lane 4 4Open', 'Lane 5 5Maintenance',
    ]);
  });

  it('shows the tapped lane and keeps it when the board updates', () => {
    const before = [lane(1, { match: match(1) }), lane(2)];
    const { rerender } = render(<LaneBoardSingle lanes={before} />);
    fireEvent.click(screen.getByRole('button', { name: /^Lane 2/ }));
    expect(pressed()).toEqual([2]);
    expect(shown()).toBe('Lane 2');
    rerender(<LaneBoardSingle lanes={[lane(1, { match: match(5) }), lane(2, { match: match(6) })]} />);
    expect(shown()).toBe('Lane 2');
    expect(screen.getByText('Round 6')).toBeInTheDocument();
  });

  it('stays on the lane it started on when that match ends', () => {
    const { rerender } = render(<LaneBoardSingle lanes={[lane(1, { match: match(1) }), lane(2, { match: match(2) })]} />);
    rerender(<LaneBoardSingle lanes={[lane(1), lane(2, { match: match(2) })]} />);
    expect(shown()).toBe('Lane 1');
  });

  it('scrolls the selected lane clear of the fades on both sides', () => {
    const size = (name: string, get: (this: HTMLElement) => number) =>
      jest.spyOn(HTMLElement.prototype, name as 'offsetLeft', 'get').mockImplementation(get);
    const spies = [
      size('offsetLeft', function () { return [...this.parentElement!.children].indexOf(this) * 76; }),
      size('offsetWidth', () => 76),
      jest.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(288),
    ];
    render(<LaneBoardSingle lanes={[1, 2, 3, 4, 5, 6, 7, 8].map((number) => lane(number))} />);
    const strip = screen.getByRole('group', { name: 'Lanes' });
    const select = (number: number) => {
      fireEvent.click(buttons()[number - 1]);
      return strip.scrollLeft;
    };
    expect(select(5)).toBe(5 * 76 + 32 - 288);
    expect(select(4)).toBe(5 * 76 + 32 - 288);
    expect(select(2)).toBe(76 - 32);
    spies.forEach((spy) => spy.mockRestore());
  });

  it('hints at lanes out of view on each side of the strip', () => {
    render(<LaneBoardSingle lanes={[1, 2, 3].map((number) => lane(number))} />);
    expect(observed).toEqual([buttons()[0], buttons()[2]]);
    inView(1, 0.99);
    expect(hints()).toEqual([]);
    inView(1, 0);
    expect(hints()).toEqual(['right']);
    inView(0.5, 0.5);
    expect(hints()).toEqual(['left', 'right']);
    inView(0, 1);
    expect(hints()).toEqual(['left']);
  });

  it('follows the new last lane when lanes are added', () => {
    const { rerender } = render(<LaneBoardSingle lanes={[lane(1), lane(2)]} />);
    rerender(<LaneBoardSingle lanes={[lane(1), lane(2), lane(3)]} />);
    expect(observed).toEqual([buttons()[0], buttons()[2]]);
  });

  it('falls back to a lane with a match when the selected one is removed', () => {
    const rest = [lane(1), lane(2, { match: match(2) })];
    const { rerender } = render(<LaneBoardSingle lanes={[...rest, lane(3)]} />);
    fireEvent.click(screen.getByRole('button', { name: /^Lane 3/ }));
    rerender(<LaneBoardSingle lanes={rest} />);
    expect(pressed()).toEqual([2]);
    expect(shown()).toBe('Lane 2');
  });
});
