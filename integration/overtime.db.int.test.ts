import type { Tx } from '@/lib/db/tx';
import { completeMatch } from '@/lib/services/scoring/match-completion';
import { recordFrameScores } from '@/lib/services/scoring/score-submission';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { expectScoresMatchFrames, getMatch, opponentId, playableMatches } from './db/play';
import { getBracketSnapshot, getParticipantPlayers, seedBracket } from './db/seed';

const db = createTestDb();
afterAll(() => closeDb(db));

async function setup(tx: Tx, scorer: 'public' | 'admin') {
  const { eventId } = await seedBracket(tx, { teams: 4, bracketFrameCount: 5 });
  const match = playableMatches(await getBracketSnapshot(tx, eventId))[0];
  const team1 = await getParticipantPlayers(tx, eventId, opponentId(match.opponent1)!);
  const team2 = await getParticipantPlayers(tx, eventId, opponentId(match.opponent2)!);
  const players = [...team1, ...team2];
  const save = (frameNumber: number, ...putts: (number | null)[]) =>
    recordFrameScores(tx, {
      eventId, matchId: match.id, scorer, frameNumber,
      scores: putts.flatMap((putts_made, i) =>
        putts_made === null ? [] : [{ event_player_id: players[i], putts_made }]
      ),
    });
  for (let frame = 1; frame <= 4; frame++) await save(frame, 2, 2, 2, 2);
  return { save, eventId, matchId: match.id };
}

describe.each(['public', 'admin'] as const)('%s overtime', (scorer) => {
  it('requires complete, tied regulation even when the missing score would be zero', async () => {
    await withRollback(db, async (tx) => {
      const { save } = await setup(tx, scorer);
      await save(5, 3, 0, 3);
      await expect(save(6, 1)).rejects.toThrow('Score every player in frames 1–5 before overtime');
      await save(5, 3, 0, 2, 0); // 20–18
      await expect(save(6, 1)).rejects.toThrow('Overtime is only for tied matches');
      await save(5, 3, 0, 2, 2); // 20–20 with the bonus
      await save(6, 1);
    });
  });

  it('allows retries and additional players but requires a tie to start the next frame', async () => {
    await withRollback(db, async (tx) => {
      const { save, eventId, matchId } = await setup(tx, scorer);
      await save(5, 2, 2, 2, 2);
      await save(6, 1);
      await save(6, 1);
      await expect(save(7, 1)).rejects.toThrow('Overtime is only for tied matches');
      await save(6, null, null, 1);
      await save(7, 2, 0, 1, 0);
      await save(7, 2, 0, 1, 0);
      await expectScoresMatchFrames(tx, eventId, matchId);
      expect((await getMatch(tx, matchId)).opponent1).toMatchObject({ score: 23 });
    });
  });

  it('allows review edits and resumes overtime once regulation is tied again', async () => {
    await withRollback(db, async (tx) => {
      const { save, eventId, matchId } = await setup(tx, scorer);
      await save(5, 2, 2, 2, 2);
      await save(6, 1);
      await save(1, 1);
      await expect(save(6, 2)).rejects.toThrow('Overtime is only for tied matches');
      await expect(save(7, 2)).rejects.toThrow('Overtime is only for tied matches');
      await save(1, 2);
      await save(6, 2);
      await completeMatch(tx, eventId, matchId, undefined, { requireRegulationFrames: true });
      expect((await getMatch(tx, matchId)).opponent1).toMatchObject({ result: 'win', score: 22 });
    });
  });
});
