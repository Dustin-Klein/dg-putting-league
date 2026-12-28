import type { LaneBoardFrame, LaneBoardMatch, LaneBoardSide } from '@/lib/types/lane-board';
import { fitNames, scorecardRows, shortTeamName, splitName } from '../lane-scorecard';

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
