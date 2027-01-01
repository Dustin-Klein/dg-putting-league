import { render, screen, within } from '@testing-library/react';
import type { LaneBoardLane, LaneBoardMatch } from '@/lib/types/lane-board';
import { LaneColumn, LaneViewerContext } from '../lane-column';

const match = (extra: Partial<LaneBoardMatch> = {}): LaneBoardMatch => ({
  id: 1, event: 'main', status: 'playing', round_name: 'WB Final', regulation_frames: 3,
  sides: [
    { score: 12, players: [{ id: 'a', player_id: 'pa', name: 'Avery Lund' }, { id: 'b', player_id: 'pb', name: 'Emery Walsh' }] },
    { score: 9, players: [{ id: 'c', player_id: 'pc', name: 'Casey Nguyen' }] },
  ],
  frames: [
    { number: 1, overtime: false, scores: { a: { points: 4, perfect: true }, b: { points: 2, perfect: false }, c: { points: 0, perfect: false } } },
    { number: 2, overtime: false, scores: { a: { points: 3, perfect: true }, c: { points: 1, perfect: false } } },
  ],
  ...extra,
});
function show(lane: Partial<LaneBoardLane>, plate = false, myPlayerId?: string) {
  const { container } = render(
    <LaneViewerContext value={{ myPlayerId }}>
      <ul>
        <LaneColumn
          widthEm={26.3}
          nameEm={1.375}
          staggered={{ nameEm: 1.85, namesEm: 6.635, rowEm: 4 }}
          plate={plate}
          lane={{ id: 'lane-3', label: 'Lane 3', maintenance: false, lent: null, match: null, ...lane }}
        />
      </ul>
    </LaneViewerContext>
  );
  return { basket: [...container.querySelectorAll('svg')].find((svg) => !svg.closest('[role=table]'))! };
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
    expect(screen.getByText('Avery Lund')).toBeInTheDocument();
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
    ['a lane lent after a match that has ended', { lent: 'after_match' }, 'Second chance', 'text-muted-foreground'],
    ['an open lane', {}, null, 'text-muted-foreground'],
  ])('marks %s', (_, lane, tag, color) => {
    const { basket } = show(lane);
    expect(screen.queryByText(/^Second chance/)?.textContent ?? null).toBe(tag);
    expect(basket).toHaveClass(color);
  });

  it('lists teams of three or four one name per line, in the order of their scores', () => {
    const players = (...ids: string[]) => ids.map((id) => ({ id, player_id: `p${id}`, name: `Player ${id.toUpperCase()}` }));
    show({
      match: match({
        sides: [{ score: 3, players: players('a', 'b', 'c', 'd') }, { score: 4, players: players('e', 'f', 'g') }],
        frames: [{ number: 1, overtime: false, scores: Object.fromEntries([...'abcdefg'].map((id, points) => [id, { points, perfect: false }])) }],
      }),
    });
    const names = row(0).getAllByRole('columnheader').filter((cell) => cell.title);
    expect(names.map((cell) => cell.textContent!.trim())).toEqual([...'ABCDEFG'].map((id) => `Player ${id}`));
    expect(names.map((cell) => cell.children.length)).toEqual(Array(7).fill(1));
    expect(names[0].parentElement).not.toHaveClass('grid-flow-col');
    expect(cells(1)).toEqual(['0', '1', '2', '3', '4', '5', '6']);
  });

  describe('doubles names', () => {
    const doubles = (first: string[], second: string[], short = true) => {
      const side = (names: string[]) => ({
        score: 1,
        players: names.map((name) => ({ id: name, player_id: `p-${name}`, name, ...(short && { short_name: `${name[0]}. ${name.split(' ')[1]}` }) })),
      });
      return match({ frames: [], sides: [side(first), side(second)] });
    };
    const header = (name: string) => screen.getByRole('columnheader', { name });

    it('gives partners a line each at opposite edges, with the full name for hover and screen readers', () => {
      show({ match: doubles(['Chris Baker', 'Dana Uhlman'], ['Jo Mustard', 'Sam Williams']) });
      for (const [name, short, edge] of [
        ['Chris Baker', 'C. Baker', 'start'], ['Dana Uhlman', 'D. Uhlman', 'end'],
        ['Jo Mustard', 'J. Mustard', 'start'], ['Sam Williams', 'S. Williams', 'end'],
      ]) {
        expect(header(name)).toHaveClass('font-score');
        expect(header(name)).toHaveAttribute('title', name);
        expect(header(name)).toHaveClass(`justify-self-${edge}`);
        expect(header(name)).toHaveStyle({ fontSize: '1.85em' });
        expect(within(header(name)).getByText(short)).toHaveAttribute('aria-hidden', 'true');
      }
      expect(row(0).getAllByRole('columnheader').map((cell) => cell.title).filter(Boolean)).toEqual([
        'Chris Baker', 'Dana Uhlman', 'Jo Mustard', 'Sam Williams',
      ]);
    });

    it('shows full names from a payload without short ones', () => {
      show({ match: doubles(['Chris Baker', 'Dana Uhlman'], ['Jo Mustard', 'Sam Williams'], false) });
      expect(screen.getByText('Chris Baker')).not.toHaveAttribute('aria-hidden');
      expect(header('Chris Baker')).toHaveClass('justify-self-start');
    });

    const dividers = () => [...document.querySelectorAll('[role=table] > svg path')].map((path) => path.getAttribute('d')!);
    const bottom = (path: string) => Number(path.split(/[ V]/).at(-1));
    it('divides partners down to the last frame and teams down to the first, without a rule under the names', () => {
      show({ match: doubles(['Chris Baker', 'Dana Uhlman'], ['Jo Mustard', 'Sam Williams']) });
      expect(document.querySelector('[role=table] > svg')).toHaveAttribute('aria-hidden', 'true');
      expect(document.querySelector('[role=table] > svg')).toHaveClass('pointer-events-none');
      const [first, second, teams] = dividers();
      const rowsTop = 6.635 + 0.25;
      expect(bottom(first)).toBeCloseTo(rowsTop + 3 * 4);
      expect(bottom(second)).toBeCloseTo(rowsTop + 3 * 4);
      expect(teams).toMatch(/^M13\.15 /);
      expect(bottom(teams)).toBeGreaterThan(6.635);
      expect(bottom(teams)).toBeLessThan(rowsTop + 2);
      expect(screen.getAllByRole('row')[0]).toHaveClass('border-transparent');
    });

    it('divides only the pair of a side playing against one', () => {
      show({ match: doubles(['Chris Baker', 'Dana Uhlman'], ['Jo Mustard']) });
      expect(dividers()).toHaveLength(2);
    });

    it('divides only the names of a called match', () => {
      show({ match: { ...doubles(['Chris Baker', 'Dana Uhlman'], ['Jo Mustard', 'Sam Williams']), status: 'called' } });
      expect(dividers().map(bottom)).toEqual([6.635, 6.635, 6.635]);
    });

    it('has no dividers in singles', () => {
      show({ match: doubles(['Chris Baker'], ['Jo Mustard']) });
      expect(dividers()).toEqual([]);
      expect(screen.getAllByRole('row')[0]).not.toHaveClass('border-transparent');
    });

    it('puts the You tag beside the name, or fills a name too long for it', () => {
      show({ match: doubles(['Chris Baker', 'Dana Uhlman'], ['Jo Mustard', 'Sam Williams']) }, false, 'p-Dana Uhlman');
      expect(within(header('Dana Uhlman You')).getByText('You')).toHaveClass('right-full');
      show({ match: doubles(['Max Featherstonehaugh', 'Al Ng'], ['Bo Li', 'Ty Yu']) }, false, 'p-Max Featherstonehaugh');
      const you = within(header('Max Featherstonehaugh You')).getByText('You');
      expect(you).toHaveClass('sr-only');
      expect(you.parentElement).toHaveClass('bg-foreground');
    });

    it('keeps a lone opponent as they were', () => {
      show({ match: doubles(['Chris Baker', 'Dana Uhlman'], ['Jo Mustard']) });
      expect(header('Jo Mustard')).not.toHaveClass('justify-self-start');
      expect(screen.getByText('Mustard')).toBeInTheDocument();
      expect(header('Jo Mustard')).toHaveStyle({ fontSize: '1.85em' });
    });
  });

  it('drops the oldest frames past ten', () => {
    const frames = Array.from({ length: 13 }, (_, index) => ({ ...match().frames[0], number: index + 1, overtime: index >= 10 }));
    show({ match: match({ regulation_frames: 10, frames }) });
    expect(screen.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(['4', '5', '6', '7', '8', '9', '10', 'OT', 'OT2', 'OT3']);
  });

  it('names the lane on its scorecard when the basket is in the strip', () => {
    const { basket } = show({ match: match() }, true);
    expect(basket).toBeUndefined();
    expect(screen.getAllByText('Lane 3')).toHaveLength(2);
  });

  it('says whether a lane without a match is open or under maintenance', () => {
    show({});
    expect(screen.getByText('Open')).toBeInTheDocument();
    show({ maintenance: true });
    expect(screen.getByText('Maintenance')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Totals' })).not.toBeInTheDocument();
  });
});
