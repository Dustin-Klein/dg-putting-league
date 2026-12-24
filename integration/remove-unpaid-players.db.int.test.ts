import { eq, inArray } from 'drizzle-orm';
import { event_players, events, qualification_frames, qualification_rounds, team_member_substitutions } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import { deleteUnpaidEventPlayers, updateEventPlayerPayment } from '@/lib/repositories/event-player-repository.db';
import { removeUnpaidPlayers } from '@/lib/services/event-player';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { cleanupLeague, seedEvent } from './db/seed';

const mockAuth: { pg?: Executor } = {};
jest.mock('@/lib/services/auth', () => ({
  authorizeEventAdmin: async () => ({ user: { id: '00000000-0000-4000-8000-000000000001' }, event: {}, pg: mockAuth.pg }),
}));

const db = createTestDb();
afterAll(() => closeDb(db));

const setPayment = (ex: Executor, ids: string[], payment: string | null) =>
  ex.update(event_players).set({ payment_type: payment }).where(inArray(event_players.id, ids));
const entryIds = async (ex: Executor, eventId: string) =>
  (await ex.select({ id: event_players.id }).from(event_players).where(eq(event_players.event_id, eventId))).map((row) => row.id).sort();

it('removes only listed entries of this event that are unpaid and in the draw, with their frames', async () => {
  await withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const event = await seedEvent(tx, { players: 6 });
    const other = await seedEvent(tx, { players: 1 });
    const [unpaid, paid, waived, substitutedOut, unlisted, unpaid2] = event.eventPlayerIds;
    await setPayment(tx, [unpaid, unpaid2, substitutedOut, unlisted, other.eventPlayerIds[0]], null);
    await setPayment(tx, [waived], 'waived');
    await tx.insert(team_member_substitutions).values({
      event_id: event.eventId, slot: 1, out_player_id: event.playerIds[3], out_event_player_id: substitutedOut, reason: 'left_early',
    });
    const [round] = await tx.insert(qualification_rounds)
      .values({ event_id: event.eventId, frame_count: 5 }).returning({ id: qualification_rounds.id });
    await tx.insert(qualification_frames).values([unpaid, paid].map((event_player_id) => ({
      qualification_round_id: round.id, event_id: event.eventId, event_player_id, frame_number: 1, putts_made: 2, points_earned: 2, putt_distance_ft: '25',
    })));

    const removed = await removeUnpaidPlayers(event.eventId, [unpaid, paid, waived, substitutedOut, unpaid2, other.eventPlayerIds[0]]);

    expect(removed.sort()).toEqual([unpaid, unpaid2].sort());
    expect(await entryIds(tx, event.eventId)).toEqual([paid, waived, substitutedOut, unlisted].sort());
    expect(await entryIds(tx, other.eventId)).toEqual(other.eventPlayerIds);
    const frames = await tx.select({ id: qualification_frames.event_player_id }).from(qualification_frames)
      .where(eq(qualification_frames.event_id, event.eventId));
    expect(frames).toEqual([{ id: paid }]);
  });
});

it('removes nobody once the bracket has started', async () => {
  await withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const event = await seedEvent(tx, { players: 2 });
    await setPayment(tx, event.eventPlayerIds, null);
    await tx.update(events).set({ status: 'bracket' }).where(eq(events.id, event.eventId));
    await expect(removeUnpaidPlayers(event.eventId, event.eventPlayerIds)).rejects.toMatchObject({ name: 'BadRequestError' });
    expect(await entryIds(tx, event.eventId)).toEqual([...event.eventPlayerIds].sort());
  });
});

it('keeps a player whose payment commits while the delete waits for the row', async () => {
  const event = await seedEvent(db, { players: 2 });
  try {
    const [paying, unpaid] = event.eventPlayerIds;
    await setPayment(db, event.eventPlayerIds, null);

    let removal!: Promise<string[]>;
    await db.transaction(async (tx) => {
      await updateEventPlayerPayment(tx, event.eventId, event.playerIds[0], 'cash');
      removal = deleteUnpaidEventPlayers(db, event.eventId, event.eventPlayerIds);
      const settled = await Promise.race([
        removal.then(() => true),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 300)),
      ]);
      expect(settled).toBe(false);
    });

    expect(await removal).toEqual([unpaid]);
    expect(await entryIds(db, event.eventId)).toEqual([paying]);
  } finally {
    await cleanupLeague(db, event);
  }
});
