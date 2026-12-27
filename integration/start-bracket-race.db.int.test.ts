import { eq } from 'drizzle-orm';
import { event_players, events, teams } from '@/lib/db/schema';
import { startBracket, startBracketPlay } from '@/lib/services/event/event-service';
import { recordQualificationScoreDb, recordQualificationScoresDb } from '@/lib/services/qualification/qualification-service';
import { closeDb, createTestDb, waitForBlockedBy } from './db/harness';
import { buildDeterministicPairings, cleanupLeague, seedEvent } from './db/seed';

const mockDb = createTestDb();
jest.mock('@/lib/services/auth', () => ({
  ...jest.requireActual('@/lib/services/auth'),
  authorizeEventAdmin: async () => ({ pg: mockDb, user: { id: null } }),
}));
afterAll(() => closeDb(mockDb));

it('starts with the qualification scores and pools committed while waiting for the event row', async () => {
  const seed = await seedEvent(mockDb, { players: 4 });
  try {
    const [event] = await mockDb.update(events)
      .set({ qualification_round_enabled: true, qualification_frame_count: 1 })
      .where(eq(events.id, seed.eventId)).returning();
    const ids = seed.eventPlayerIds;
    await recordQualificationScoresDb(mockDb, event, 1, ids.map((eventPlayerId, puttsMade) => ({
      eventPlayerId, puttsMade,
    })));

    let start: ReturnType<typeof startBracketPlay> | undefined;
    await mockDb.transaction(async (tx) => {
      await recordQualificationScoreDb(tx, event, ids[0], 1, 3);
      start = startBracketPlay(event.id);
      await waitForBlockedBy(tx);
    });
    await start;

    const rows = await mockDb.select().from(event_players).where(eq(event_players.event_id, event.id));
    const entries = new Map(rows.map(row => [row.id, row]));
    expect(entries.get(ids[0])).toMatchObject({ pfa_score: '4.00', scoring_method: 'qualification', pool: 'A' });
    expect(entries.get(ids[2])).toMatchObject({ pfa_score: '2.00', pool: 'B' });
    await expect(recordQualificationScoreDb(mockDb, event, ids[0], 1, 0))
      .rejects.toThrow('Event is not accepting qualification scores');
  } finally {
    await cleanupLeague(mockDb, seed);
  }
});

it('tells the second of two simultaneous starts that the bracket has already started', async () => {
  const seed = await seedEvent(mockDb, { players: 4 });
  try {
    let second: Promise<unknown> | undefined;
    await mockDb.transaction(async (tx) => {
      const { poolAssignments, teamPairings } = buildDeterministicPairings(seed);
      await startBracket(tx, seed.eventId, poolAssignments, teamPairings);
      second = startBracketPlay(seed.eventId).catch((error: unknown) => error);
      await waitForBlockedBy(tx);
    });
    expect(await second).toMatchObject({ name: 'ConflictError', message: 'The bracket has already started' });
    expect(await mockDb.select().from(teams).where(eq(teams.event_id, seed.eventId))).toHaveLength(2);
  } finally {
    await cleanupLeague(mockDb, seed);
  }
});
