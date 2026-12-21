import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { event_players, league_player_settings, players } from '@/lib/db/schema';
import type { Executor, Tx } from '@/lib/db/tx';
import { createPlayerInEvent } from '@/lib/services/event-player';
import { closeDb, createTestDb } from './db/harness';
import { cleanupLeague, seedEvent, type SeededEvent } from './db/seed';

const mockAuth: { pg?: Executor } = {};
jest.mock('@/lib/services/auth', () => ({
  authorizeEventAdmin: async () => ({ user: { id: '00000000-0000-4000-8000-000000000001' }, event: {}, pg: mockAuth.pg }),
  authorizeEventView: async (eventId: string) => ({ user: null, event: { id: eventId }, isAdmin: true, pg: mockAuth.pg }),
}));

const mockEntryStep: { fail?: (tx: Tx) => Promise<never> } = {};
jest.mock('@/lib/services/handicap/snapshot', () => {
  const actual = jest.requireActual<typeof import('@/lib/services/handicap/snapshot')>('@/lib/services/handicap/snapshot');
  return {
    ...actual,
    refreshEntrySnapshots: async (...args: Parameters<typeof actual.refreshEntrySnapshots>) => {
      await actual.refreshEntrySnapshots(...args);
      await mockEntryStep.fail?.(args[0]);
    },
  };
});

// The service gets the Db itself, not a withRollback transaction, so it commits or rolls back for real.
const db = createTestDb();
mockAuth.pg = db;

let seeded: SeededEvent;
let email: string;
beforeEach(async () => {
  email = `it-${randomUUID()}@example.test`;
  seeded = await seedEvent(db, { players: 0 });
});
afterEach(async () => {
  mockEntryStep.fail = undefined;
  await cleanupLeague(db, seeded);
  await db.delete(players).where(eq(players.email, email));
});
afterAll(() => closeDb(db));

/** Player, setting and entry counts; the event and league are this test's own. */
async function savedRows(ex: Executor) {
  const [player, setting, entry] = [
    await ex.select().from(players).where(eq(players.email, email)),
    await ex.select().from(league_player_settings).where(eq(league_player_settings.league_id, seeded.leagueId)),
    await ex.select().from(event_players).where(eq(event_players.event_id, seeded.eventId)),
  ];
  return { players: player.length, settings: setting.length, entries: entry.length };
}

it('saves the player, their default pool in the event league and the entry', async () => {
  const entry = await createPlayerInEvent(seeded.eventId, { name: 'New Player', email, defaultPool: 'A' });

  expect(entry).toMatchObject({
    event_id: seeded.eventId,
    is_new: true,
    player: { full_name: 'New Player', default_pool: 'A' },
  });
  expect(await savedRows(db)).toEqual({ players: 1, settings: 1, entries: 1 });
});

it('leaves no player, setting or entry behind when the entry step fails', async () => {
  let beforeFailure: Awaited<ReturnType<typeof savedRows>> | undefined;
  mockEntryStep.fail = async (tx) => {
    beforeFailure = await savedRows(tx);
    throw new Error('entry failed');
  };

  await expect(
    createPlayerInEvent(seeded.eventId, { name: 'Stray Player', email, defaultPool: 'A' })
  ).rejects.toThrow('entry failed');

  expect(beforeFailure).toEqual({ players: 1, settings: 1, entries: 1 });
  expect(await savedRows(db)).toEqual({ players: 0, settings: 0, entries: 0 });
});
