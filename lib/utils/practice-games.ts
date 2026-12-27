import type { PracticeSet } from '@/lib/types/practice';

export interface GameTile {
  value: string;
  label: string;
}

function totalMakes(sets: PracticeSet[]) {
  return sets.reduce((total, set) => total + set.makes, 0);
}

function feet(distances: number[]) {
  return [...new Set(distances)].sort((a, b) => a - b).join(' and ') + ' ft';
}

export function ladderPoints({ distanceFt, makes }: PracticeSet) {
  return makes * (distanceFt / 5 - 1);
}

/** Expects the six sets of a finished version 1 game. */
export function ladderSummary(sets: PracticeSet[]) {
  const farthestFt = Math.max(...sets.map(set => set.distanceFt));
  return { farthestFt, tiles: [bestSetTile(sets), farthestTile(sets, farthestFt)] };
}

function bestSetTile(sets: PracticeSet[]): GameTile {
  const top = Math.max(...sets.map(ladderPoints));
  if (top === 0) return { value: '+0', label: 'No makes this time' };
  const best = sets.filter(set => ladderPoints(set) === top);
  return {
    value: `+${top}`,
    label: `Best ${best.length === 1 ? 'set' : 'sets'}, from ${feet(best.map(set => set.distanceFt))}`,
  };
}

function farthestTile(sets: PracticeSet[], farthestFt: number): GameTile {
  const value = `${farthestFt} ft`;
  const there = sets.filter(set => set.distanceFt === farthestFt);
  const result = `${totalMakes(there)}/${there.length * 5}`;
  const last = sets[sets.length - 1];
  if (farthestFt === 30) return { value, label: `Reached the top, ${result}` };
  if (last.distanceFt === farthestFt && last.makes >= 4) return { value, label: `Still climbing, ${last.makes}/5` };
  if (farthestFt === 10) return { value, label: `Stayed here, ${result}` };
  return { value, label: `Stopped the climb, ${result}` };
}

/** Expects the 18 putts of a finished version 1 game: six rounds from the same three distances. */
export function pressureSummary(sets: PracticeSet[]) {
  const rows = sets.slice(0, 3).map(({ distanceFt }, row) => {
    const putts = sets.filter((_, index) => index % 3 === row);
    return { distanceFt, putts, makes: totalMakes(putts) };
  });
  const rounds = rows[0].putts.map((_, round) => totalMakes(sets.slice(round * 3, round * 3 + 3)));
  return { rows, rounds, tiles: [bestRoundTile(rounds), weakestTile(rows)] };
}

function bestRoundTile(rounds: number[]): GameTile {
  const top = Math.max(...rounds);
  const count = rounds.filter(makes => makes === top).length;
  const result = `${top} of 3`;
  if (count === 1) {
    return {
      value: `Round ${rounds.indexOf(top) + 1}`,
      label: top === 3 ? `Perfect, ${result}` : `Best round, ${result}`,
    };
  }
  const all = count === rounds.length;
  const prefix = top === 3 ? 'Perfect, ' : all ? '' : 'Best, ';
  return { value: all ? `All ${count} rounds` : `${count} rounds`, label: `${prefix}${result} each` };
}

function weakestTile(rows: { distanceFt: number; makes: number }[]): GameTile {
  const fewest = Math.min(...rows.map(row => row.makes));
  const weakest = rows.filter(row => row.makes === fewest);
  const result = `${fewest} of 6`;
  if (weakest.length === rows.length) {
    return { value: fewest === 6 ? 'Perfect' : 'Even', label: `${result} from each distance` };
  }
  return {
    value: feet(weakest.map(row => row.distanceFt)),
    label: `${fewest >= 4 ? 'Fewest makes' : 'Needs work'}, ${result}${weakest.length > 1 ? ' each' : ''}`,
  };
}
