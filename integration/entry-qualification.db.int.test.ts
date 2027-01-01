import { asc, eq } from 'drizzle-orm';
import { event_players, events, qualification_frames, qualification_rounds } from '@/lib/db/schema';
import type { Executor, Tx } from '@/lib/db/tx';
import { previewTeams, startBracketPlay } from '@/lib/services/event/event-service';
import {
  getEntryQualification,
  getEventQualificationStatus,
  recordQualificationScoresDb,
  saveEntryQualification,
} from '@/lib/services/qualification/qualification-service';
import { updateEventPlayerPayment } from '@/lib/repositories/event-player-repository.db';
import { closeDb, createTestDb, waitForBlockedBy, withRollback } from './db/harness';
import { cleanupLeague, seedEvent } from './db/seed';

const mockAdmin: { tx?: Executor } = {};
jest.mock('@/lib/services/auth', () => ({
  ...jest.requireActual('@/lib/services/auth'),
  authorizeEventAdmin: async () => ({ pg: mockAdmin.tx, user: { id: null } }),
}));

const db = createTestDb();
afterAll(() => closeDb(db));

const FRAMES = 2;

async function seedQualifying(tx: Executor, settings: Partial<typeof events.$inferInsert> = {}) {
  mockAdmin.tx = tx;
  const seeded = await seedEvent(tx, { players: 4 });
  await tx.update(events)
    .set({ qualification_round_enabled: true, qualification_frame_count: FRAMES, ...settings })
    .where(eq(events.id, seeded.eventId));
  return seeded;
}

const framesOf = (tx: Executor, id: string) => tx.select().from(qualification_frames)
  .where(eq(qualification_frames.event_player_id, id)).orderBy(asc(qualification_frames.frame_number));
const roundsOf = (tx: Tx, eventId: string) => tx.select().from(qualification_rounds)
  .where(eq(qualification_rounds.event_id, eventId));
const change = (frameNumber: number, puttsMade: number, expectedPuttsMade: number | null = null) => (
  { frameNumber, puttsMade, expectedPuttsMade }
);
const both = (puttsMade: number) => [1, 2].map((frameNumber) => change(frameNumber, puttsMade));

describe('correcting a qualification score as an admin', () => {
  it('reaches the roster status and the next preview, and keeps the stamp', () => withRollback(db, async (tx) => {
    const { eventId, eventPlayerIds } = await seedQualifying(tx);
    for (const frame of [1, 2]) {
      await recordQualificationScoresDb(tx, { id: eventId }, frame, eventPlayerIds.map((eventPlayerId) => ({
        eventPlayerId, puttsMade: 1,
      })));
    }
    const [id] = eventPlayerIds;
    const before = await framesOf(tx, id);
    await tx.update(event_players).set({ putt_distance_ft: '33' }).where(eq(event_players.id, id));

    const view = await saveEntryQualification(eventId, id, [change(2, 3, 1)], null);
    expect(view.frames).toEqual([
      { frame_number: 1, putts_made: 1, points_earned: 1 },
      { frame_number: 2, putts_made: 3, points_earned: 4 },
    ]);

    const after = await framesOf(tx, id);
    const stamp = (frame: (typeof after)[number]) => [frame.id, frame.putt_distance_ft, frame.zone_period_id];
    expect(after.map(stamp)).toEqual(before.map(stamp));
    const { players } = await getEventQualificationStatus(eventId);
    expect(players.find((player) => player.event_player_id === id)).toMatchObject({ total_points: 5, is_complete: true });
    const preview = await previewTeams(eventId);
    expect(preview.players.find((player) => player.eventPlayerId === id)?.pfaScore).toBe(5);
  }));

  it('enters every frame before a round exists, and the bracket then starts', () => withRollback(db, async (tx) => {
    const { eventId, eventPlayerIds } = await seedQualifying(tx, { qualification_distance_ft: '24.50' });

    expect(await getEntryQualification(eventId, eventPlayerIds[0])).toMatchObject({
      frame_count: FRAMES, qualification_distance_ft: 24.5, putt_distance_ft: 24.5, frames: [],
    });
    expect(await roundsOf(tx, eventId)).toHaveLength(0);

    for (const id of eventPlayerIds) await saveEntryQualification(eventId, id, both(2), 24.5);
    expect(await roundsOf(tx, eventId)).toMatchObject([{ frame_count: FRAMES, status: 'in_progress' }]);
    expect(await framesOf(tx, eventPlayerIds[0])).toMatchObject([
      { putt_distance_ft: '24.50', zone_period_id: null },
      { putt_distance_ft: '24.50', zone_period_id: null },
    ]);
    expect((await startBracketPlay(eventId)).status).toBe('bracket');
  }));

  it('refuses a stale or missing shared distance and writes nothing', () => withRollback(db, async (tx) => {
    const { eventId, eventPlayerIds: [id] } = await seedQualifying(tx, { qualification_distance_ft: '24.50' });
    for (const shown of [27, undefined]) {
      await expect(saveEntryQualification(eventId, id, both(2), shown)).rejects.toMatchObject({ name: 'ConflictError' });
    }
    expect(await framesOf(tx, id)).toHaveLength(0);
    expect(await roundsOf(tx, eventId)).toHaveLength(0);
  }));

  it('refuses unpaid players, entries of other events and frames outside the round', () => withRollback(db, async (tx) => {
    const { eventId, eventPlayerIds: [paid, unpaid] } = await seedQualifying(tx);
    const other = await seedEvent(tx, { players: 1 });
    await tx.update(event_players).set({ payment_type: null }).where(eq(event_players.id, unpaid));

    for (const [id, message] of [[unpaid, 'must be marked as paid'], [other.eventPlayerIds[0], 'Event player not found']]) {
      await expect(getEntryQualification(eventId, id)).rejects.toThrow(message);
      await expect(saveEntryQualification(eventId, id, both(2))).rejects.toThrow(message);
      expect(await framesOf(tx, id)).toHaveLength(0);
    }
    await expect(saveEntryQualification(eventId, paid, [...both(2), change(3, 1)]))
      .rejects.toThrow('Frame number must be between 1 and 2');
    expect(await framesOf(tx, paid)).toHaveLength(0);
  }));

  it.each(['created', 'bracket', 'completed'] as const)('refuses an event in %s', (status) => withRollback(db, async (tx) => {
    const { eventId, eventPlayerIds: [id] } = await seedQualifying(tx, { status });
    const message = 'Event is not accepting qualification scores';
    await expect(getEntryQualification(eventId, id)).rejects.toThrow(message);
    await expect(saveEntryQualification(eventId, id, both(2))).rejects.toThrow(message);
    expect(await framesOf(tx, id)).toHaveLength(0);
  }));

  it('refuses to overwrite a zero recorded after the scores were shown, and writes nothing', () => withRollback(db, async (tx) => {
    const { eventId, eventPlayerIds: [id] } = await seedQualifying(tx);
    await recordQualificationScoresDb(tx, { id: eventId }, 1, [{ eventPlayerId: id, puttsMade: 0 }]);

    await expect(saveEntryQualification(eventId, id, both(3))).rejects.toMatchObject({ name: 'ConflictError' });
    expect(await framesOf(tx, id)).toMatchObject([{ frame_number: 1, putts_made: 0 }]);
  }));

  it('refuses a stale correction and a repeated one, but merges changes to other frames', () => withRollback(db, async (tx) => {
    const { eventId, eventPlayerIds: [id] } = await seedQualifying(tx);
    await saveEntryQualification(eventId, id, [change(1, 1)]);
    await saveEntryQualification(eventId, id, [change(1, 2, 1)]);

    for (const stale of [change(1, 3, 1), change(1, 2, 1)]) {
      await expect(saveEntryQualification(eventId, id, [stale])).rejects.toMatchObject({ name: 'ConflictError' });
    }
    const view = await saveEntryQualification(eventId, id, [change(2, 3)]);
    expect(view.frames.map((frame) => frame.putts_made)).toEqual([2, 3]);
  }));
});

describe('a payment removed during a correction', () => {
  async function withCommittedEvent(
    fn: (seeded: { eventId: string; entryId: string; playerId: string }) => Promise<void>
  ) {
    const seeded = await seedQualifying(db);
    try {
      await fn({ eventId: seeded.eventId, entryId: seeded.eventPlayerIds[0], playerId: seeded.playerIds[0] });
    } finally {
      await cleanupLeague(db, seeded);
    }
  }

  it('refuses the correction when the payment goes first', () => withCommittedEvent(async ({ eventId, entryId, playerId }) => {
    let saving!: Promise<PromiseSettledResult<unknown>[]>;
    await db.transaction(async (tx) => {
      await updateEventPlayerPayment(tx, eventId, playerId, null);
      saving = Promise.allSettled([saveEntryQualification(eventId, entryId, both(2))]);
      await waitForBlockedBy(tx);
    });
    expect(await saving).toMatchObject([
      { status: 'rejected', reason: { message: expect.stringContaining('must be marked as paid') } },
    ]);
    expect(await framesOf(db, entryId)).toHaveLength(0);
  }));

  it('makes the payment change wait when the correction goes first', () => withCommittedEvent(async ({ eventId, entryId, playerId }) => {
    let unpaying!: Promise<PromiseSettledResult<unknown>[]>;
    await db.transaction(async (tx) => {
      mockAdmin.tx = tx;
      await saveEntryQualification(eventId, entryId, both(2));
      unpaying = Promise.allSettled([updateEventPlayerPayment(db, eventId, playerId, null)]);
      await waitForBlockedBy(tx);
    });
    expect(await unpaying).toMatchObject([{ status: 'fulfilled', value: { payment_type: null } }]);
    expect(await framesOf(db, entryId)).toHaveLength(2);
  }));
});
