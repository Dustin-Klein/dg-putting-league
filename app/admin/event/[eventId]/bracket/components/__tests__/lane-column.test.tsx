import { render, screen, within } from '@testing-library/react';
import type { LaneBoardLane, LaneBoardMatch } from '@/lib/types/lane-board';
import { LaneColumn } from '../lane-column';

const match = (extra: Partial<LaneBoardMatch> = {}): LaneBoardMatch => ({
  id: 1, event: 'main', status: 'playing', round_name: 'WB Final', regulation_frames: 3,
  sides: [
    { score: 12, players: [{ id: 'a', name: 'Avery Lund' }, { id: 'b', name: 'Emery Walsh' }] },
    { score: 9, players: [{ id: 'c', name: 'Casey Nguyen' }] },
  ],
  frames: [
    { number: 1, overtime: false, scores: { a: { points: 4, perfect: true }, b: { points: 2, perfect: false }, c: { points: 0, perfect: false } } },
    { number: 2, overtime: false, scores: { a: { points: 3, perfect: true }, c: { points: 1, perfect: false } } },
  ],
  ...extra,
});
function show(lane: Partial<LaneBoardLane>) {
  const { container } = render(<ul><LaneColumn lane={{ id: 'lane-3', label: 'Lane 3', maintenance: false, lent: null, match: null, ...lane }} /></ul>);
  return { basket: container.querySelector('svg')! };
}
const row = (index: number) => within(screen.getAllByRole('row')[index]);
const cells = (index: number) => row(index).getAllByRole('cell').map((cell) => cell.textContent);

describe('LaneColumn', () => {
  it('lines up names and every frame, with a dash for a missing player', () => {
    show({ match: match() });
    expect(row(0).getAllByRole('columnheader').map((cell) => cell.textContent!.trim())).toEqual([
      'Avery Lund', 'Emery Walsh', 'Frame', 'Casey Nguyen',
    ]);
    expect(cells(1)).toEqual(['4', '2', '0']);
    expect(cells(2)).toEqual(['3', '–', '1']);
    expect(row(2).getByRole('rowheader', { name: 'Frame 2' })).toHaveTextContent('2');
    expect(screen.getAllByRole('row')).toHaveLength(4);
  });

  it('brightens perfect frames and highlights only the current one', () => {
    show({ match: match() });
    expect(row(1).getByText('4')).toHaveClass('text-foreground');
    expect(row(1).getByText('2')).toHaveClass('text-muted-foreground');
    expect(screen.getAllByRole('row').map((r) => r.classList.contains('bg-success/15'))).toEqual([false, false, true, false]);
  });

  it('names the frame being played when nobody has a score in it', () => {
    show({ match: match({ frames: [] }) });
    expect(screen.getByText('Frame 1')).toBeInTheDocument();
    expect(screen.getByText('Playing')).toBeInTheDocument();
  });

  it('keeps the frame name in the Frame column of a row without scores', () => {
    show({ match: match({ frames: [] }) });
    const frameColumn = [...screen.getAllByRole('row')[0].querySelectorAll('[role=columnheader]')].findIndex((c) => c.textContent === 'Frame');
    for (const [index, name] of [[1, 'Frame 1'], [2, 'Frame 2']] as const) {
      const all = [...screen.getAllByRole('row')[index].querySelectorAll('[role=cell], [role=rowheader]')];
      expect(all).toHaveLength(4);
      expect(all[frameColumn]).toBe(row(index).getByRole('rowheader', { name }));
    }
  });

  it('takes totals from the match, names their side, and dims only the trailing one', () => {
    show({ match: match() });
    expect(screen.getByRole('group', { name: 'Totals' })).toHaveTextContent('Lund & Walsh 12Casey Nguyen 9');
    const totals = within(screen.getByRole('group', { name: 'Totals' }));
    expect(totals.getByText('12')).not.toHaveClass('text-muted-foreground');
    expect(totals.getByText('9')).toHaveClass('text-muted-foreground');
  });

  it('shows no score as 0 once playing, and an unknown side as TBD', () => {
    show({ match: match({ frames: [], sides: [{ score: null, players: [] }, { score: null, players: [] }] }) });
    expect(screen.getByRole('group', { name: 'Totals' })).toHaveTextContent('TBD 0TBD 0');
    expect(screen.getAllByText('TBD')).toHaveLength(4);
  });

  it('sends the players of a called match to the lane', () => {
    const { basket } = show({ match: match({ status: 'called', frames: [] }) });
    expect(screen.getByText('Head to lane 3')).toBeInTheDocument();
    expect(screen.getByText('Avery')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Totals' })).toHaveTextContent('Lund & Walsh –Casey Nguyen –');
    expect(screen.queryByText('Playing')).not.toBeInTheDocument();
    expect(basket).toHaveClass('text-warning');
  });

  it.each<[string, Partial<LaneBoardLane>, string | null, string]>([
    ['a main match', { match: match() }, null, 'text-success'],
    ['a main match on a lane lent after it', { match: match(), lent: 'after_match' }, 'Second chance is next here', 'text-success'],
    ['a second chance match', { match: match({ event: 'second_chance' }), lent: 'now' }, 'Second chance', 'text-info'],
    ['a called second chance match', { match: match({ event: 'second_chance', status: 'called' }), lent: 'now' }, 'Second chance', 'text-warning'],
    ['a lent lane with no match', { lent: 'now' }, 'Second chance', 'text-muted-foreground'],
    ['an open lane', {}, null, 'text-muted-foreground'],
  ])('marks %s', (_, lane, tag, color) => {
    const { basket } = show(lane);
    expect(screen.queryByText(/^Second chance/)?.textContent ?? null).toBe(tag);
    expect(basket).toHaveClass(color);
  });

  it('says whether a lane without a match is open or under maintenance', () => {
    show({});
    expect(screen.getByText('Open')).toBeInTheDocument();
    show({ maintenance: true });
    expect(screen.getByText('Maintenance')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Totals' })).not.toBeInTheDocument();
  });
});
