import { eq, inArray } from 'drizzle-orm';
import { events, frame_results, match_frames } from '@/lib/db/schema';
import type { Executor, Tx } from '@/lib/db/tx';
import { clearBracketPlacements, manuallyAdvanceTeam } from '@/lib/services/bracket/bracket-service';
import { completeMatch } from '@/lib/services/scoring/match-completion';
import { MatchStatus } from '@/lib/types/bracket';
import { closeDb, createTestDb, waitForBlockedBy, withRollback } from './db/harness';
import { opponentId, playMatch, scoreMatch } from './db/play';
import { cleanupLeague, getBracketSnapshot, seedBracket } from './db/seed';

let mockPg: Executor;
jest.mock('@/lib/services/auth/require-event-admin', () => ({
  requireEventAdmin: async () => ({ pg: mockPg, user: { id: null } }),
}));
jest.mock('@/lib/services/auth', () => ({
  authorizeEventView: async () => ({ pg: mockPg, user: { id: null }, isAdmin: true }),
}));

const db = createTestDb();
afterAll(() => closeDb(db));

const inRollback = (fn: (tx: Tx) => Promise<void>) =>
  withRollback(db, async (tx) => {
    mockPg = tx;
    await fn(tx);
  });

async function laneMatch(ex: Executor, eventId: string) {
  return (await getBracketSnapshot(ex, eventId)).matches.find((m) => m.lane_id != null)!;
}

async function storedScores(ex: Executor, eventId: string) {
  const matchIds = (await getBracketSnapshot(ex, eventId)).matches.map((m) => m.id);
  return {
    frames: await ex.select().from(match_frames)
      .where(inArray(match_frames.bracket_match_id, matchIds)).orderBy(match_frames.id),
    results: await ex.select().from(frame_results)
      .where(inArray(frame_results.bracket_match_id, matchIds)).orderBy(frame_results.id),
  };
}

const noScores = { frames: [], results: [] };

it('rejects a completed event and changes nothing', () =>
  inRollback(async (tx) => {
    const { eventId } = await seedBracket(tx, { teams: 4, laneCount: 1 });
    await playMatch(tx, eventId, (await laneMatch(tx, eventId)).id, 'opponent1');
    await tx.update(events).set({ status: 'completed' }).where(eq(events.id, eventId));
    const bracket = await getBracketSnapshot(tx, eventId);
    const scores = await storedScores(tx, eventId);
    expect(scores.results).toHaveLength(20);

    await expect(clearBracketPlacements(eventId)).rejects.toThrow('Event is not in bracket play');

    expect(await getBracketSnapshot(tx, eventId)).toEqual(bracket);
    expect(await storedScores(tx, eventId)).toEqual(scores);
  }));

it('deletes the scores of finished and running matches, and only in this event', () =>
  inRollback(async (tx) => {
    const { eventId } = await seedBracket(tx, { teams: 4, laneCount: 1 });
    const other = await seedBracket(tx, { teams: 2, laneCount: 1 });
    await playMatch(tx, eventId, (await laneMatch(tx, eventId)).id, 'opponent1');
    await scoreMatch(tx, eventId, (await laneMatch(tx, eventId)).id, 'opponent2', 2);
    await scoreMatch(tx, other.eventId, (await laneMatch(tx, other.eventId)).id, 'opponent1', 2);
    const otherScores = await storedScores(tx, other.eventId);

    await clearBracketPlacements(eventId);

    expect(await storedScores(tx, eventId)).toEqual(noScores);
    expect(await storedScores(tx, other.eventId)).toEqual(otherScores);
    const { matches, lanes } = await getBracketSnapshot(tx, eventId);
    for (const match of matches) {
      expect([opponentId(match.opponent1), opponentId(match.opponent2)]).toEqual([null, null]);
      expect(match).toMatchObject({ status: MatchStatus.Waiting, lane_id: null });
    }
    expect(lanes.map((lane) => lane.status)).toEqual(['idle']);
  }));

it('starts a refilled match at no score, so it cannot be completed on the old one', () =>
  inRollback(async (tx) => {
    const { eventId } = await seedBracket(tx, { teams: 4, laneCount: 1 });
    const match = await laneMatch(tx, eventId);
    await scoreMatch(tx, eventId, match.id, 'opponent1');

    await clearBracketPlacements(eventId);
    for (const slot of ['opponent1', 'opponent2'] as const) {
      await manuallyAdvanceTeam(eventId, match.id, opponentId(match[slot])!, slot);
    }

    const refilled = (await getBracketSnapshot(tx, eventId)).matches.find((m) => m.id === match.id)!;
    expect(refilled.status).toBe(MatchStatus.Ready);
    for (const slot of ['opponent1', 'opponent2'] as const) {
      expect(opponentId(refilled[slot])).toBe(opponentId(match[slot]));
      expect((refilled[slot] as { score?: number }).score ?? 0).toBe(0);
    }
    await expect(completeMatch(tx, eventId, match.id, undefined, { requireRegulationFrames: true }))
      .rejects.toThrow('All players must be scored');
    await expect(completeMatch(tx, eventId, match.id)).rejects.toThrow('tied score');
  }));

it('deletes a frame that was being saved when the clear started', async () => {
  mockPg = db;
  const seeded = await seedBracket(db, { teams: 4, laneCount: 1 });
  try {
    const { eventId } = seeded;
    const match = await laneMatch(db, eventId);
    let clear!: Promise<unknown>;
    await db.transaction(async (tx) => {
      await scoreMatch(tx, eventId, match.id, 'opponent1', 1);
      clear = clearBracketPlacements(eventId);
      clear.catch(() => undefined);
      await waitForBlockedBy(tx);
    });
    await clear;

    expect(await storedScores(db, eventId)).toEqual(noScores);
    expect(await laneMatch(db, eventId)).toBeUndefined();
  } finally {
    await cleanupLeague(db, seeded);
  }
});
