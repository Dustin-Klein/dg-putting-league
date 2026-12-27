import { updateEventSettingsTx } from '@/lib/services/event/event-service';
import { clearScoreOverride, correctMatchScores } from '@/lib/services/scoring/match-scoring';
import { closeDb, createTestDb, waitForBlockedBy } from './db/harness';
import { playOutBracket } from './db/play';
import { cleanupLeague, getBracketSnapshot, seedBracket } from './db/seed';

const mockDb = createTestDb();
jest.mock('@/lib/services/auth/require-event-admin', () => ({
  requireEventAdmin: async () => ({ pg: mockDb, user: { id: null } }),
}));
afterAll(() => closeDb(mockDb));

async function grandFinals(eventId: string) {
  const { matches } = await getBracketSnapshot(mockDb, eventId);
  return matches.filter(match => match.group_number === 3);
}

it.each(['correct', 'clear', 'correct while completing'])(
  'protects completed event scores and the grand final reset against %s',
  async action => {
    const event = await mockDb.transaction(tx => seedBracket(tx, { teams: 4, doubleGrandFinal: true }));
    const { eventId } = event;
    try {
      await playOutBracket(mockDb, eventId, () => 'opponent1');
      const [final] = await grandFinals(eventId);
      await correctMatchScores(eventId, final.id, 20, 15);
      const before = await grandFinals(eventId);
      expect(before).toHaveLength(2);
      expect(before[0]).toMatchObject({ score_override_1: 20, score_override_2: 15 });

      const correct = () => correctMatchScores(eventId, final.id, 21, 16);
      let pending!: ReturnType<typeof correct>;
      await mockDb.transaction(async tx => {
        await updateEventSettingsTx(tx, eventId, { status: 'completed' });
        if (action === 'correct while completing') {
          pending = correct();
          await waitForBlockedBy(tx);
        }
      });
      if (action === 'correct') pending = correct();
      if (action === 'clear') pending = clearScoreOverride(eventId, final.id);
      await expect(pending).rejects.toThrow('Event is not in bracket play');
      expect(await grandFinals(eventId)).toEqual(before);
    } finally {
      await cleanupLeague(mockDb, event);
    }
  }
);
