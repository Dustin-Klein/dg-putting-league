import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BracketView } from '@/app/admin/event/[eventId]/bracket/components/bracket-view';
import { BracketsManager } from 'brackets-manager';
import { Status } from 'brackets-model';
import type { BracketResetContext } from '@/lib/repositories/bracket-repository.db';
import { MemoryBracketStorage } from '@/lib/services/bracket/memory-bracket-storage';
import { slotViolations } from '../slot-integrity';
import { buildProgressionSourceMap, buildTaintedSlotPlan } from '@/lib/services/bracket/bracket-service';
jest.mock('@/lib/db/client', () => ({}));

type Format = 'simple' | 'double' | 'single' | 'third-place';

async function play(teams: number, format: Format, skip?: number) {
  const single = format === 'single' || format === 'third-place';
  const storage = new MemoryBracketStorage();
  const manager = new BracketsManager(storage);
  await manager.create.stage({
    tournamentId: 1, name: 'Reset', type: single ? 'single_elimination' : 'double_elimination',
    seeding: Array.from({ length: teams === 4 ? 4 : 8 }, (_, i) => i < teams ? String(i + 1) : null),
    settings: {
      ...(single ? { consolationFinal: format === 'third-place' } : { grandFinal: format }),
      seedOrdering: ['inner_outer'], balanceByes: true,
    },
  });
  // Draw by match before playing so skipping a feeder never shifts unrelated results.
  let seed = teams;
  const topWins = new Set(storage.dump('match').filter(() => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed < 2 ** 31;
  }).map(m => m.id));
  const played: number[] = [];
  for (;;) {
    const next = storage.dump('match').find(m => m.id !== skip && m.status === Status.Ready &&
      m.opponent1?.id != null && m.opponent2?.id != null);
    if (!next) break;
    const top = topWins.has(next.id);
    await manager.update.match({
      id: next.id,
      opponent1: { score: top ? 2 : 1, result: top ? 'win' : 'loss' },
      opponent2: { score: top ? 1 : 2, result: top ? 'loss' : 'win' },
    });
    played.push(Number(next.id));
  }
  const bracket = {
    stage: storage.dump('stage')[0], groups: storage.dump('group'),
    rounds: storage.dump('round'), matches: storage.dump('match'),
    participants: storage.dump('participant'),
  };
  return { bracket, context: bracket as unknown as BracketResetContext, manager, played };
}

describe.each(['simple', 'double', 'single', 'third-place'] as const)('%s', format => {
  it.each([4, 5, 6, 8])('matches independent replay after each reset with %i teams', async teams => {
    const { bracket, context, manager, played } = await play(teams, format);
    const expected = format === 'single' ? teams - 1 : format === 'third-place' ? teams : 2 * teams - 2;
    expect(played).toHaveLength(expected + Number(format === 'double' && played.includes(context.matches.at(-1)!.id)));
    const sources = await buildProgressionSourceMap(bracket);
    expect(slotViolations(context, sources)).toEqual(new Set());
    for (const target of played) {
      const plan = await buildTaintedSlotPlan(target, context, async id =>
        (await manager.find.nextMatches(id)).map(m => Number(m.id)));
      const after = structuredClone(context);
      for (const match of after.matches) {
        if (match.id !== target && !plan.affectedMatchIds.includes(match.id)) continue;
        for (const slot of ['opponent1', 'opponent2'] as const) {
          if (match[slot]) match[slot] = { id: plan.taintedSlotsByMatch.get(match.id)?.has(slot) ? null : match[slot].id };
        }
      }
      expect(slotViolations(after, sources)).toEqual(new Set());
      const replay = await play(teams, format, target);
      const slots = (bracket: BracketResetContext) => bracket.matches.map(m =>
        [m.id, m.opponent1?.id, m.opponent2?.id]);
      expect(slots(after)).toEqual(slots(replay.context));
    }
  });
});

it('flags a stale finalist even when the two teams are distinct', async () => {
  const { bracket, context } = await play(6, 'simple');
  const sources = await buildProgressionSourceMap(bracket);
  const final = context.matches.at(-1)!;
  const feeder = context.matches.find(m => m.id === sources[final.id].opponent2!.sourceMatchId)!;
  delete feeder.opponent1!.result;
  delete feeder.opponent2!.result;
  expect(slotViolations(context, sources)).toEqual(new Set([`${final.id}:opponent2:${final.opponent2!.id}`]));
});

it('shows the loser of M1 through a hidden top bye when M1 is reset with six teams', async () => {
  const { played } = await play(6, 'simple');
  const { bracket } = await play(6, 'simple', played[0]);
  // A reset scrubs the automatic BYE result that a fresh replay still has.
  for (const match of bracket.matches) {
    if (match.opponent1 === null && match.opponent2?.id === null) delete match.opponent2.result;
  }
  const progressionSourceMap = await buildProgressionSourceMap(bracket);
  const html = renderToStaticMarkup(createElement(BracketView, {
    data: { bracket, progressionSourceMap, teams: [], lanes: [], participantTeamMap: {}, laneMap: {} },
  }));
  expect(html.replace(/<[^>]*>/g, ' ')).toMatch(/M6\s+TBD\s+Loser of M1\b/);
});
