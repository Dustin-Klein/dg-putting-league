import { BracketsManager } from 'brackets-manager';
import { eq } from 'drizzle-orm';
import { match_frames } from '@/lib/db/schema';
import { getBracketResetContext, mergedMatchOpponents } from '@/lib/repositories/bracket-repository.db';
import { DrizzleBracketStorage } from '@/lib/repositories/bracket-storage.db';
import { clearBracketPlacements, manuallyAdvanceTeam, resetMatchResult, snapshotStorage } from '@/lib/services/bracket/bracket-service';
import type { Tx } from '@/lib/db/tx';
import { closeDb, createCountingTestDb, withRollback } from './db/harness';
import { seedBracket } from './db/seed';
import { opponentId, playMatch, playableMatches, scoreMatch } from './db/play';
import { getBracketSnapshot } from './db/seed';

let mockTx: Tx;
jest.mock('@/lib/services/event/event-service', () => ({
  ...jest.requireActual('@/lib/services/event/event-service'),
  requireEventAdmin: async () => ({ pg: mockTx, user: { id: null } }),
}));
jest.mock('@/lib/repositories/bracket-repository.db', () => {
  const actual = jest.requireActual('@/lib/repositories/bracket-repository.db');
  return { ...actual, mergedMatchOpponents: jest.fn(actual.mergedMatchOpponents) };
});

const counting = createCountingTestDb();
afterAll(() => closeDb(counting.db));

/** Every match's next matches, from the database and from the in-memory snapshot. */
async function nextMatchesBothWays(tx: Tx, eventId: string) {
  const context = (await getBracketResetContext(tx, eventId))!;
  const fromDb = new BracketsManager(new DrizzleBracketStorage(tx, eventId)).find;
  const fromSnapshot = new BracketsManager(snapshotStorage(context)).find;

  const expected: Record<number, number[]> = {};
  const actual: Record<number, number[]> = {};
  let snapshotQueries = 0;
  for (const match of context.matches) {
    expected[match.id] = (await fromDb.nextMatches(match.id)).map((m) => Number(m.id));
    const { total } = await counting.count(async () => {
      actual[match.id] = (await fromSnapshot.nextMatches(match.id)).map((m) => Number(m.id));
    });
    snapshotQueries += total;
  }
  return { expected, actual, snapshotQueries };
}

describe('reset graph traversal over the loaded snapshot', () => {
  it.each([
    { teams: 2, doubleGrandFinal: true },
    { teams: 5, doubleGrandFinal: true },
    { teams: 8, doubleGrandFinal: false },
    { teams: 13, doubleGrandFinal: true },
    { teams: 16, doubleGrandFinal: true },
  ])('finds the same next matches as the database for $teams teams (double GF: $doubleGrandFinal)', async (opts) => {
    await withRollback(counting.db, async (tx) => {
      const event = await seedBracket(tx, { ...opts, laneCount: 2 });

      const fresh = await nextMatchesBothWays(tx, event.eventId);
      expect(fresh.actual).toEqual(fresh.expected);
      expect(fresh.snapshotQueries).toBe(0);

      // Part-way through, after progression has rewritten opponents.
      for (let i = 0; i < opts.teams; i++) {
        const [next] = playableMatches(await getBracketSnapshot(tx, event.eventId));
        if (!next) break;
        await playMatch(tx, event.eventId, next.id, i % 2 === 0 ? 'opponent1' : 'opponent2');
      }
      const played = await nextMatchesBothWays(tx, event.eventId);
      expect(played.actual).toEqual(played.expected);
      expect(played.snapshotQueries).toBe(0);
    });
  });
});

it('keeps a manual advance on the other side of a reset', async () => {
  await withRollback(counting.db, async tx => {
    mockTx = tx;
    const { eventId } = await seedBracket(tx, { teams: 4, laneCount: 2 });
    const snap = await getBracketSnapshot(tx, eventId);
    const [first, second] = playableMatches(snap);
    const final = snap.matches.find(m => m.group_number === 1 && m.round_number === 2)!;
    const manual = opponentId(second.opponent1)!;
    await playMatch(tx, eventId, first.id, 'opponent1');
    await manuallyAdvanceTeam(eventId, final.id, manual, 'opponent2');
    await resetMatchResult(eventId, first.id);
    const after = (await getBracketSnapshot(tx, eventId)).matches.find(m => m.id === final.id)!;
    expect(opponentId(after.opponent1)).toBeNull();
    expect(opponentId(after.opponent2)).toBe(manual);
  });
});

it('rolls back lane changes and deleted frames when a reset introduces a duplicate', async () => {
  await withRollback(counting.db, async tx => {
    mockTx = tx;
    const { eventId } = await seedBracket(tx, { teams: 4, laneCount: 1 });
    const target = (await getBracketSnapshot(tx, eventId)).matches.find(m => m.lane_id != null)!;
    await scoreMatch(tx, eventId, target.id, 'opponent1', 1);
    const before = await getBracketSnapshot(tx, eventId);
    const frames = () => tx.select().from(match_frames).where(eq(match_frames.bracket_match_id, target.id));
    const original = await frames();
    expect(original).toHaveLength(1);
    const actual = jest.requireActual<typeof import('@/lib/repositories/bracket-repository.db')>(
      '@/lib/repositories/bracket-repository.db'
    );
    jest.mocked(mergedMatchOpponents)
      .mockImplementationOnce(actual.mergedMatchOpponents)
      .mockImplementationOnce((match, first, _second, status) =>
        actual.mergedMatchOpponents(match, first, first, status));
    await expect(resetMatchResult(eventId, target.id)).rejects.toThrow('Invalid bracket placement');
    expect(await getBracketSnapshot(tx, eventId)).toEqual(before);
    expect(await frames()).toEqual(original);
  });
});

it('keeps both loser feeds distinct after clearing and manually refilling placements', async () => {
  await withRollback(counting.db, async tx => {
    mockTx = tx;
    const { eventId } = await seedBracket(tx, { teams: 4, laneCount: 2 });
    const firstRound = playableMatches(await getBracketSnapshot(tx, eventId)).sort((a, b) => a.number - b.number);
    await clearBracketPlacements(eventId);
    for (const match of firstRound) {
      for (const slot of ['opponent1', 'opponent2'] as const) {
        await manuallyAdvanceTeam(eventId, match.id, opponentId(match[slot])!, slot);
      }
    }
    for (const match of firstRound) await playMatch(tx, eventId, match.id, 'opponent1');

    const loserSlots = async () => {
      const snap = await getBracketSnapshot(tx, eventId);
      const match = snap.matches.find(m => m.group_number === 2 && m.round_number === 1)!;
      return [opponentId(match.opponent1), opponentId(match.opponent2)];
    };
    const losers = firstRound.map(m => opponentId(m.opponent2));
    expect(await loserSlots()).toEqual(losers);
    await resetMatchResult(eventId, firstRound[0].id);
    expect(await loserSlots()).toEqual([null, losers[1]]);
  });
});
