import { helpers } from 'brackets-manager';
import type { Match } from 'brackets-model';
import type { BracketResetContext } from '@/lib/repositories/bracket-repository.db';
import type { MatchProgressionSources } from '@/lib/types/bracket';

/** Include the participant in each key so a different invalid placement is a new violation. */
export function slotViolations(context: BracketResetContext, sources: Record<number, MatchProgressionSources>) {
  const matches = new Map(context.matches.map(m => [m.id, m]));
  const groups = new Map(context.groups.map(g => [g.id, g.number]));
  const rounds = new Map(context.rounds.map(r => [r.id, r.number]));
  const violations = new Set<string>();

  for (const match of context.matches) {
    if (match.opponent1?.id != null && match.opponent1.id === match.opponent2?.id) {
      violations.add(`${match.id}:duplicate:${match.opponent1.id}`);
    }
    const group = groups.get(match.group_id);
    const round = rounds.get(match.round_id);
    if (group === 1 && round === 1) continue;
    const resetFinal = group === 3 && round === 2;
    for (const slot of ['opponent1', 'opponent2'] as const) {
      const id = match[slot]?.id;
      if (id == null) continue;
      // A second grand final repeats both sides in their original order.
      const source = sources[match.id]?.[resetFinal ? 'opponent1' : slot];
      const parent = source && matches.get(source.sourceMatchId);
      const winner = parent && helpers.getMatchResult(parent as Match);
      if (parent && winner) {
        const side = resetFinal ? slot : source.sourceOutcome === 'winner' ? winner : helpers.getOtherSide(winner);
        if (parent[side]?.id === id) continue;
      }
      violations.add(`${match.id}:${slot}:${id}`);
    }
  }
  return violations;
}
