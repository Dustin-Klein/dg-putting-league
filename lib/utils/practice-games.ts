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
