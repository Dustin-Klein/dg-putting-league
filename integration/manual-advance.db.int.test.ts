import type { Executor } from '@/lib/db/tx';
import { manuallyAdvanceTeam } from '@/lib/services/bracket/bracket-service';
import { MatchStatus } from '@/lib/types/bracket';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { getMatch, opponentId } from './db/play';
import { getBracketSnapshot, seedBracket } from './db/seed';

let mockPg: Executor;
jest.mock('@/lib/services/auth/require-event-admin', () => ({
  requireEventAdmin: async () => ({ pg: mockPg, user: { id: null } }),
}));

const db = createTestDb();
afterAll(() => closeDb(db));

it.each([
  ['opponent1', 'opponent2'],
  ['opponent2', 'opponent1'],
] as const)('rejects the team in %s for %s, and still takes another team', (taken, free) =>
  withRollback(db, async (tx) => {
    mockPg = tx;
    const { eventId } = await seedBracket(tx, { teams: 4 });
    const { matches } = await getBracketSnapshot(tx, eventId);
    const isEmpty = (m: (typeof matches)[number]) =>
      opponentId(m.opponent1) == null && opponentId(m.opponent2) == null;
    const first = matches.find((m) => m.status === MatchStatus.Ready)!;
    const target = matches.find(isEmpty)!;
    const [teamA, teamB] = [opponentId(first.opponent1)!, opponentId(first.opponent2)!];

    await manuallyAdvanceTeam(eventId, target.id, teamA, taken);
    const before = await getMatch(tx, target.id);
    await expect(manuallyAdvanceTeam(eventId, target.id, teamA, free)).rejects.toThrow(
      'This team is already in the other slot of this match'
    );
    expect(await getMatch(tx, target.id)).toEqual(before);

    await manuallyAdvanceTeam(eventId, target.id, teamB, free);
    const filled = await getMatch(tx, target.id);
    expect([opponentId(filled[taken]), opponentId(filled[free])]).toEqual([teamA, teamB]);
  }));
