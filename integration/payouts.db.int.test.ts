import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { events } from '@/lib/db/schema';
import { updateEventPayouts, updateEventSettingsTx } from '@/lib/services/event/event-service';
import { closeDb, createTestDb, waitForBlockedBy } from './db/harness';
import { cleanupLeague, seedBracket } from './db/seed';

const mockDb = createTestDb();
jest.mock('@/lib/services/auth', () => ({
  ...jest.requireActual('@/lib/services/auth'),
  authorizeEventAdmin: async () => ({ pg: mockDb, user: { id: null } }),
}));
afterAll(() => closeDb(mockDb));

const original = [{ place: 1, percentage: 100 }];
const edited = [{ place: 1, percentage: 60 }, { place: 2, percentage: 40 }];

async function storedPayouts(eventId: string) {
  const [event] = await mockDb
    .select({ status: events.status, structure: events.payout_structure, pool: events.payout_pool_override })
    .from(events).where(eq(events.id, eventId));
  return { ...event, pool: event.pool === null ? null : Number(event.pool) };
}

it('edits payouts during bracket play and rejects an edit that waited on completion', async () => {
  const seed = await seedBracket(mockDb, { teams: 2 });
  try {
    await updateEventPayouts(seed.eventId, original, 50);
    expect(await storedPayouts(seed.eventId)).toEqual({ status: 'bracket', structure: original, pool: 50 });

    let edit: Promise<unknown> | undefined;
    await mockDb.transaction(async (tx) => {
      await updateEventSettingsTx(tx, seed.eventId, { status: 'completed', force: true });
      edit = updateEventPayouts(seed.eventId, edited, 80).catch((error: unknown) => error);
      await waitForBlockedBy(tx);
    });
    expect(await edit).toMatchObject({
      name: 'BadRequestError',
      message: 'Payout structure can only be edited during bracket play',
    });
    expect(await storedPayouts(seed.eventId)).toEqual({ status: 'completed', structure: original, pool: 50 });
  } finally {
    await cleanupLeague(mockDb, seed);
  }
});

it('reports a missing event as not found', async () => {
  await expect(updateEventPayouts(randomUUID(), original)).rejects.toMatchObject({ name: 'NotFoundError' });
});
