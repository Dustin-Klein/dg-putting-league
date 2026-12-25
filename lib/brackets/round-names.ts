import { groupRole, type BracketFormat } from './format';
import { isHiddenMatch } from './match-numbering';

interface NamedRound {
  id: number | string;
  matches: ReadonlyArray<Parameters<typeof isHiddenMatch>[0]>;
}

/**
 * A round's heading. `groupRounds` is every round of the group in order; rounds with only
 * hidden matches (byes, an unplayed reset) are not counted, so `round` must have a visible match.
 */
export function getRoundName(
  format: BracketFormat,
  group: { number: number },
  groupRounds: readonly NamedRound[],
  round: { id: number | string }
): string {
  const labelRounds = groupRounds.filter((r) => r.matches.some((match) => !isHiddenMatch(match)));
  const total = labelRounds.length;
  const number = labelRounds.findIndex((r) => r.id === round.id) + 1;

  switch (groupRole(format, group.number)) {
    case 'main':
      if (number === total) return 'Final';
      if (number === total - 1) return 'Semifinals';
      if (number === total - 2) return 'Quarterfinals';
      return `Round ${number}`;
    case 'third_place':
      return '3rd Place';
    case 'winners':
      if (number === total) return 'WB Final';
      if (number === total - 1) return 'WB Semifinal';
      return `WB Round ${number}`;
    case 'losers':
      return number === total ? 'LB Final' : `LB Round ${number}`;
    case 'grand_final':
      return number === 1 ? 'Grand Final' : 'Grand Final Reset';
    default:
      return `Round ${number}`;
  }
}
