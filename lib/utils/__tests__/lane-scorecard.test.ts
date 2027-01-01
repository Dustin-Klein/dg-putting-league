import type { LaneBoardFrame, LaneBoardMatch, LaneBoardSide } from '@/lib/types/lane-board';
import { fitNames, fitStaggeredNames, rosterShortNames, scorecardRows, shortTeamName, splitName } from '../lane-scorecard';

const REGULATION = 3;
const side = (score: number | null, ...ids: string[]): LaneBoardSide => ({
  score, players: ids.map((id) => ({ id, player_id: id, name: id })),
});
const frame = (number: number, ...ids: string[]): LaneBoardFrame => ({
  number,
  overtime: number > REGULATION,
  scores: Object.fromEntries(ids.map((id) => [id, { points: 1, perfect: false }])),
});
const full = (...numbers: number[]) => numbers.map((number) => frame(number, 'a', 'b', 'c', 'd'));

function rows(frames: LaneBoardFrame[], totals: [number | null, number | null] = [0, 0]) {
  const match: LaneBoardMatch = {
    id: 1, event: 'main', status: 'playing', round_name: '', regulation_frames: REGULATION, frames,
    sides: [side(totals[0], 'a', 'b'), side(totals[1], 'c', 'd')],
  };
  return scorecardRows(match).map((row) => `${row.name}: ${row.state}`);
}

describe('scorecardRows', () => {
  it('highlights the next regulation frame', () => {
    expect(rows([])).toEqual(['Frame 1: current', 'Frame 2: upcoming', 'Frame 3: upcoming']);
    expect(rows(full(1), [5, 2])).toEqual(['Frame 1: scored', 'Frame 2: current', 'Frame 3: upcoming']);
  });

  it('highlights a frame missing a player before any later frame', () => {
    expect(rows([...full(1), frame(2, 'a', 'c', 'd')])).toEqual([
      'Frame 1: scored', 'Frame 2: current', 'Frame 3: upcoming',
    ]);
    expect(rows([frame(1, 'a'), frame(2, 'b')])[0]).toBe('Frame 1: current');
  });

  it('adds an overtime frame while the totals are tied, by the totals and not the frames', () => {
    expect(rows(full(1, 2, 3), [9, 9])).toEqual([
      'Frame 1: scored', 'Frame 2: scored', 'Frame 3: scored', 'Overtime: current',
    ]);
    expect(rows(full(1, 2, 3), [null, 0]).at(-1)).toBe('Overtime: current');
    expect(rows(full(1, 2, 3, 4), [9, 9]).slice(3)).toEqual(['Overtime: scored', 'Overtime 2: current']);
  });

  it('highlights nothing once every frame is scored and the totals differ', () => {
    expect(rows(full(1, 2, 3), [9, 8])).toEqual(['Frame 1: scored', 'Frame 2: scored', 'Frame 3: scored']);
    expect(rows(full(1, 2, 3, 4), [9, 8]).at(-1)).toBe('Overtime: scored');
  });

  it('keeps a partly scored overtime highlighted, tied or not, without another row', () => {
    const frames = [...full(1, 2, 3), frame(4, 'a', 'b', 'c')];
    expect(rows(frames, [12, 9]).slice(3)).toEqual(['Overtime: current']);
    expect(rows(frames, [9, 9]).slice(3)).toEqual(['Overtime: current']);
  });
});

describe('names', () => {
  it('splits a name after the first word', () => {
    expect(splitName(' Elizabeth  Van Der Berg ')).toEqual(['Elizabeth', 'Van Der Berg']);
    expect(splitName('Cher')).toEqual(['Cher']);
  });

  it('shortens teams to last names and keeps single players whole', () => {
    expect(shortTeamName(['Jordan Pike', 'Cher'])).toBe('Pike & Cher');
    expect(shortTeamName(['Drew Lang'])).toBe('Drew Lang');
  });

  const fit = (...names: string[]) => fitNames([side(0, ...names), side(0, 'Bo Li')], 11.8);
  it('keeps the designed face for names that fit', () => {
    expect(fit('Casey Nguyen', 'Wes Alvarez')).toEqual({ condensed: false, size: 1.375 });
    expect(fit('Christopher Lund')).toEqual({ condensed: false, size: 1.375 });
  });

  it('condenses, then shrinks, down to a minimum', () => {
    expect(fit('Ty Harrison', 'Bo Li')).toEqual({ condensed: true, size: 1.375 });
    const long = fit('Christopher Montgomery', 'Bo Li');
    expect(long.condensed).toBe(true);
    expect(long.size).toBeGreaterThan(1.1875);
    expect(long.size).toBeLessThan(1.375);
    expect(fit('Maximilian Featherstonehaugh', 'Bo Li')).toEqual({ condensed: true, size: 1.1875 });
  });

  it('lets names grow in a wide lane only as far as they fit', () => {
    expect(fitNames([side(0, 'Casey Nguyen', 'Bo Li')], 40, 1.75)).toEqual({ condensed: false, size: 1.75 });
    const { condensed, size } = fitNames([side(0, 'Casey Nguyen', 'Wes Alvarez')], 13, 1.75);
    expect(condensed).toBe(false);
    expect(size).toBeGreaterThan(1.375);
    expect(size).toBeLessThan(1.75);
  });

  it('gives each player of a bigger team the whole side', () => {
    const names = ['Drew Lang', 'Max Boyd', 'Kai Hale'];
    expect(fitNames([side(0, ...names), side(0, 'Bo Li')], 11.8)).toEqual({ condensed: false, size: 1.375 });
    expect(fitNames([side(0, ...names, 'Christopher Montgomery')], 11.8).condensed).toBe(true);
  });

  it('accepts a side that is not known yet', () => {
    expect(fitNames([side(null), side(null)], 11.8)).toEqual({ condensed: false, size: 1.375 });
  });
});

describe('rosterShortNames', () => {
  const shorts = (...names: string[]) => [...rosterShortNames(names.map((name, i) => ({ player_id: `${i}`, name }))).values()];

  it('keeps a first initial and the rest of the name', () => {
    expect(shorts('Chris Baker', ' mary  Van Der Berg ', 'Cher')).toEqual(['C. Baker', 'M. Van Der Berg', 'Cher']);
  });

  it('gives different players who would share a short name their full ones', () => {
    expect(shorts('Chris Baker', 'Cody BAKER', 'Dana Baker')).toEqual(['Chris Baker', 'Cody BAKER', 'D. Baker']);
  });

  it('does not count one player in both events as two', () => {
    const chris = { player_id: 'chris', name: 'Chris Baker' };
    expect(rosterShortNames([chris, chris])).toEqual(new Map([['chris', 'C. Baker']]));
  });
});

describe('fitStaggeredNames', () => {
  const fourLanes = 11.8;
  const fit = (names: string[], me?: string) => fitStaggeredNames([side(0, ...names), side(0, 'B. Li', 'A. Yu')], fourLanes, 1.85, me);

  it.each([[['C. Baker', 'D. Uhlman']], [['T. Hendrickson', 'S. Williams']], [['M. Hernandez', 'N. Castellano']]])(
    'sets typical names at the full size: %j', (names) => {
      expect(fit(names)).toMatchObject({ size: 1.85, inset: 0.4 });
    }
  );

  it('shrinks long names, with less space at the edges, down to a minimum', () => {
    const long = fit(['J. Xu', 'W. Worthington-Smythe']);
    expect(long.inset).toBe(0.2);
    expect(long.size).toBeGreaterThan(1.1875);
    expect(long.size).toBeLessThan(1.375);
    expect(fit(['Maximilian Featherstonehaugh', 'B. Li']).size).toBe(1.1875);
  });

  it('uses the short name when there is one', () => {
    const baker = { id: 'a', player_id: 'a', name: 'Bartholomew Baker' };
    const size = (short_name?: string) =>
      fitStaggeredNames([{ score: 0, players: [{ ...baker, short_name }, { ...baker, short_name }] }, side(0)], fourLanes, 9).size;
    expect(size('B. Baker')).toBeGreaterThan(size());
  });

  it('divides partners in the middle, and beside a name that reaches past it', () => {
    const middle = fourLanes / 2;
    const divider = (names: string[], me?: string) => fit(names, me).dividers[0]!;
    expect(divider(['B. Li', 'A. Yu'])).toEqual({ first: middle, second: middle, middle });

    const firstLong = divider(['T. Hendrickson', 'A. Yu']);
    expect(firstLong.first).toBeGreaterThan(middle + 2);
    expect(firstLong.second).toBe(middle);
    const secondLong = divider(['B. Li', 'N. Castellano']);
    expect(secondLong.first).toBe(middle);
    expect(secondLong.second).toBeLessThan(middle - 2);

    for (const names of [['T. Hendrickson', 'N. Castellano'], ['W. Worthington-Smythe', 'M. Featherstonehaugh']]) {
      const { first, second } = divider(names);
      expect(first).toBeGreaterThan(middle);
      expect(first).toBeLessThan(fourLanes);
      expect(second).toBeLessThan(middle);
      expect(second).toBeGreaterThan(0);
    }

    expect(divider(['B. Li', 'A. Yu'], 'B. Li').first).toBeGreaterThan(middle);
    expect(divider(['B. Li', 'A. Yu'], 'A. Yu').second).toBeLessThan(middle);
  });

  it('keeps the divider clear of letters the font lacks, which are wider', () => {
    const [name, size] = ['山田太郎', 1.85];
    const { first } = fitStaggeredNames([side(0, name, 'A. Yu'), side(0)], fourLanes, size).dividers[0]!;
    expect(first).toBeGreaterThan(fourLanes / 4 + (name.length * size) / 2);
  });

  it('has no divider on a side that is not a pair', () => {
    expect(fitStaggeredNames([side(0, 'B. Li', 'A. Yu'), side(0, 'Jo Xu')], fourLanes, 1.85).dividers[1]).toBeNull();
  });

  it('leaves room for a You tag unless that would make the name too small', () => {
    expect(fit(['C. Montgomery', 'B. Li'], 'C. Montgomery').tagged).toBe(true);
    expect(fit(['C. Montgomery', 'B. Li'], 'C. Montgomery').size).toBeLessThan(1.85);
    const long = ['W. Worthington-Smythe', 'B. Li'];
    expect(fit(long, long[0])).toMatchObject({ tagged: false, size: fit(long).size });
  });

  it.each([[11.8, 1.375, 1.85], [13.9, 1.375, 1.85], [16.6, 1.75, 2.25], [32.3, 1.75, 2.25]])(
    'is never smaller than names sharing a line, even in full (side of %dem)',
    (width, largest, staggered) => {
      for (let first = 2; first <= 16; first++) {
        for (let last = 2; last <= 16; last++) {
          const name = `${'n'.repeat(first)} ${'n'.repeat(last)}`;
          for (const names of [[name, 'Bo Li'], ['Bo Li', name]]) {
            const sides = [side(0, ...names), side(0)];
            expect(fitStaggeredNames(sides, width, staggered).size).toBeGreaterThanOrEqual(fitNames(sides, width, largest).size);
          }
        }
      }
    }
  );
});
