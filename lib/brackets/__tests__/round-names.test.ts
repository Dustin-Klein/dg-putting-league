import { Status } from 'brackets-model';
import type { BracketFormat } from '../format';
import { getRoundName } from '../round-names';

const ready = { status: Status.Ready, opponent1: { id: 1 }, opponent2: { id: 2 } };
const finished = { status: Status.Archived, opponent1: { id: 1, score: 5 }, opponent2: { id: 2, score: 3 } };
const bye = { status: Status.Locked, opponent1: { id: 1 }, opponent2: null };
const unplayed = { status: Status.Archived, opponent1: { id: 1 }, opponent2: { id: 2 } };

type TestMatch = { status: Status; opponent1: unknown; opponent2: unknown };

/** Names of the rounds the bracket shows, given each round's matches. */
function names(format: BracketFormat, groupNumber: number, roundMatches: TestMatch[][], shown = roundMatches.map((_, i) => i)) {
  const rounds = roundMatches.map((matches, id) => ({ id, matches }));
  return shown.map((i) => getRoundName(format, { number: groupNumber }, rounds, rounds[i]));
}

describe('getRoundName', () => {
  it('names winners bracket rounds back from the final', () => {
    expect(names('double_elimination', 1, [[ready], [ready], [ready], [ready]])).toEqual([
      'WB Round 1', 'WB Round 2', 'WB Semifinal', 'WB Final',
    ]);
    expect(names('double_elimination', 1, [[ready]])).toEqual(['WB Final']);
  });

  it('names losers bracket rounds, with no semifinal', () => {
    expect(names('double_elimination', 2, [[ready], [ready], [ready]])).toEqual([
      'LB Round 1', 'LB Round 2', 'LB Final',
    ]);
  });

  it('names the grand final and its reset', () => {
    expect(names('double_elimination', 3, [[ready], [ready]])).toEqual(['Grand Final', 'Grand Final Reset']);
    expect(names('double_elimination', 3, [[finished], [unplayed]], [0])).toEqual(['Grand Final']);
  });

  it('names single elimination rounds back from the final', () => {
    expect(names('single_elimination', 1, [[ready], [ready], [ready], [ready], [ready]])).toEqual([
      'Round 1', 'Round 2', 'Quarterfinals', 'Semifinals', 'Final',
    ]);
  });

  it('names the third-place match', () => {
    expect(names('single_elimination', 2, [[ready]])).toEqual(['3rd Place']);
  });

  it('does not count a round with only byes, but counts a finished or partly bye round', () => {
    expect(names('double_elimination', 2, [[bye, bye], [bye, ready], [finished], [ready]], [1, 2, 3])).toEqual([
      'LB Round 1', 'LB Round 2', 'LB Final',
    ]);
  });

  it('numbers rounds of a group it does not know', () => {
    expect(names('double_elimination', 4, [[ready], [ready]])).toEqual(['Round 1', 'Round 2']);
  });
});
