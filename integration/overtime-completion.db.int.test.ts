import type { Tx } from '@/lib/db/tx';
import { getOrCreateFrameId } from '@/lib/repositories/frame-repository.db';
import { setScoreOverride } from '@/lib/repositories/match-scores-repository.db';
import { completeMatch } from '@/lib/services/scoring/match-completion';
import { recordFrameScores } from '@/lib/services/scoring/score-submission';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { getMatch, opponentId, playableMatches } from './db/play';
import { getBracketSnapshot, getParticipantPlayers, seedBracket } from './db/seed';

const db = createTestDb();
afterAll(() => closeDb(db));

async function setup(tx: Tx, scorer: 'public' | 'admin') {
  const { eventId } = await seedBracket(tx, { teams: 4, bracketFrameCount: 5 });
  const match = playableMatches(await getBracketSnapshot(tx, eventId))[0];
  const matchId = match.id;
  const players = [
    ...await getParticipantPlayers(tx, eventId, opponentId(match.opponent1)!),
    ...await getParticipantPlayers(tx, eventId, opponentId(match.opponent2)!),
  ];
  const save = (frameNumber: number, ...putts: number[]) =>
    recordFrameScores(tx, {
      eventId, matchId, scorer, frameNumber,
      scores: putts.map((putts_made, i) => ({ event_player_id: players[i], putts_made })),
    });
  for (let frame = 1; frame <= 5; frame++) await save(frame, 2, 2, 2, 2);
  const finish = () => completeMatch(tx, eventId, matchId, undefined, {
    requireRegulationFrames: scorer === 'public',
  });
  return { save, eventId, matchId, finish };
}

describe.each(['public', 'admin'] as const)('%s overtime completion', (scorer) => {
  it.each([5, 6])('refuses overtime after frame %i was corrected to a lead', async (frame) => {
    await withRollback(db, async (tx) => {
      const { save, eventId, matchId, finish } = await setup(tx, scorer);
      if (frame === 6) await save(6, 2, 2, 2, 2);
      await save(frame + 1, 2);
      await save(frame, 1); // Team 2 won by one before overtime gave team 1 the lead.
      const before = await getBracketSnapshot(tx, eventId);
      await expect(finish()).rejects.toThrow(
        'Overtime was scored, but the match was already decided before it. Fix the frame scores, or ask an admin to enter the final scores.'
      );
      expect(await getBracketSnapshot(tx, eventId)).toEqual(before);

      if (scorer === 'public') {
        await save(frame, 2);
        await finish();
        expect((await getMatch(tx, matchId)).opponent1).toMatchObject({ result: 'win', score: frame * 4 + 2 });
      } else {
        await completeMatch(tx, eventId, matchId, { team1Score: 19, team2Score: 20 });
        expect((await getMatch(tx, matchId)).opponent2).toMatchObject({ result: 'win', score: 20 });
      }
    });
  });

  it.each([6, 8])('accepts a deciding frame %i followed by an empty frame', async (last) => {
    await withRollback(db, async (tx) => {
      const { save, matchId, finish } = await setup(tx, scorer);
      for (let frame = 6; frame < last; frame++) await save(frame, 3, 0, 2, 2);
      await save(last, 2, 0, 1, 0);
      await getOrCreateFrameId(tx, matchId, last + 1, true);
      await finish();
      expect((await getMatch(tx, matchId)).opponent1).toMatchObject({ result: 'win' });
    });
  });
});

it('uses a stored manual final score even when overtime is stale', async () => {
  await withRollback(db, async (tx) => {
    const { save, matchId, finish } = await setup(tx, 'admin');
    await save(6, 2);
    await save(5, 1);
    await setScoreOverride(tx, matchId, { team1Score: 19, team2Score: 20 }, 'manual', null);
    await finish();
    expect((await getMatch(tx, matchId)).opponent2).toMatchObject({ result: 'win', score: 20 });
  });
});
