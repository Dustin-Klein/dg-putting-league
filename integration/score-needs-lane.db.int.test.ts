import { eq } from 'drizzle-orm';
import { frame_results, match_frames } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import { recordFrameScores } from '@/lib/services/scoring/score-submission';
import { MatchStatus } from '@/lib/types/bracket';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { getMatch, opponentId, playableMatches } from './db/play';
import { getBracketSnapshot, getParticipantPlayers, seedBracket } from './db/seed';

const db = createTestDb();
afterAll(() => closeDb(db));

async function readyMatch(tx: Executor, withLane: boolean) {
  const { eventId } = await seedBracket(tx, { teams: 4, laneCount: 1 });
  const match = playableMatches(await getBracketSnapshot(tx, eventId))
    .find((m) => (m.lane_id !== null) === withLane)!;
  expect(match.status).toBe(MatchStatus.Ready);
  const players = await getParticipantPlayers(tx, eventId, opponentId(match.opponent1)!);
  return {
    eventId,
    matchId: match.id,
    frameNumber: 1,
    scores: [{ event_player_id: players[0], putts_made: 2 }],
  };
}

describe('lane requirement for frame scoring', () => {
  it('rejects a public start without a lane and leaves the match and frames untouched', async () => {
    await withRollback(db, async (tx) => {
      const input = await readyMatch(tx, false);
      const before = await getMatch(tx, input.matchId);
      await expect(recordFrameScores(tx, { ...input, scorer: 'public' }))
        .rejects.toThrow('Match has no lane assigned');
      expect(await getMatch(tx, input.matchId)).toEqual(before);
      expect(await tx.select().from(match_frames).where(eq(match_frames.bracket_match_id, input.matchId))).toEqual([]);
      expect(await tx.select().from(frame_results).where(eq(frame_results.bracket_match_id, input.matchId))).toEqual([]);
    });
  });

  it('lets a public scorer start a match on a lane', async () => {
    await withRollback(db, async (tx) => {
      const input = await readyMatch(tx, true);
      await recordFrameScores(tx, { ...input, scorer: 'public' });
      expect((await getMatch(tx, input.matchId)).status).toBe(MatchStatus.Running);
    });
  });

  it('lets an admin start a match without a lane and a public scorer continue it', async () => {
    await withRollback(db, async (tx) => {
      const input = await readyMatch(tx, false);
      await recordFrameScores(tx, { ...input, scorer: 'admin' });
      expect(await getMatch(tx, input.matchId)).toMatchObject({ status: MatchStatus.Running, lane_id: null });
      await recordFrameScores(tx, { ...input, frameNumber: 2, scorer: 'public' });
      expect(await tx.select().from(frame_results).where(eq(frame_results.bracket_match_id, input.matchId))).toHaveLength(2);
    });
  });
});
