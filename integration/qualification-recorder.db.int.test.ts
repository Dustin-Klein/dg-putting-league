import { eq } from 'drizzle-orm';
import { qualification_frames, qualification_rounds } from '@/lib/db/schema';
import { entryZoneStamp } from '@/lib/repositories/frame-repository.db';
import { closeDb, createTestDb } from './db/harness';
import { cleanupLeague, seedEvent, type SeededEvent } from './db/seed';
import { testUsers } from './db/users';

const db = createTestDb(1);
let event: SeededEvent | undefined;

afterAll(async () => {
  if (event) await cleanupLeague(db, event);
  await closeDb(db);
});

it('keeps a corrected frame when the admin who recorded it is deleted', async () => {
  const users = testUsers();
  let frameId: string;
  try {
    const recorder = await users.create();
    event = await seedEvent(db, { players: 1 });
    const [entryId] = event.eventPlayerIds;
    const [round] = await db.insert(qualification_rounds)
      .values({ event_id: event.eventId }).returning({ id: qualification_rounds.id });
    const [frame] = await db.insert(qualification_frames).values({
      qualification_round_id: round.id,
      event_id: event.eventId,
      event_player_id: entryId,
      ...entryZoneStamp(entryId),
      frame_number: 1,
      putts_made: 2,
      points_earned: 2,
      recorded_by: recorder.id,
    }).returning();
    expect(frame.recorded_by).toBe(recorder.id);
    frameId = frame.id;
  } finally {
    await users.cleanup(); // deletes the recorder's auth user
  }

  expect(await db.select().from(qualification_frames).where(eq(qualification_frames.id, frameId)))
    .toMatchObject([{ putts_made: 2, points_earned: 2, recorded_by: null }]);
});
