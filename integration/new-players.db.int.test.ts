import { eq } from 'drizzle-orm';
import { event_players, events } from '@/lib/db/schema';
import { getNewEventPlayerIds } from '@/lib/repositories/event-repository.db';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { seedEvent } from './db/seed';

const db = createTestDb();
afterAll(() => closeDb(db));

describe('getNewEventPlayerIds', () => {
  it('flags only players with no earlier-dated entry in the same league', async () => {
    await withRollback(db, async (tx) => {
      // Tonight: players 0..3. Player 0 played an earlier night; player 1 only a later one;
      // player 2 an earlier night in another league; player 3 a same-day linked event.
      const tonight = await seedEvent(tx, { players: 4 });
      const [p0, p1, p2, p3] = tonight.playerIds;
      const earlier = await seedEvent(tx, { players: 0, leagueId: tonight.leagueId });
      const later = await seedEvent(tx, { players: 0, leagueId: tonight.leagueId });
      const sameDay = await seedEvent(tx, { players: 0, leagueId: tonight.leagueId });
      const otherLeague = await seedEvent(tx, { players: 0 });
      await tx.update(events).set({ event_date: '2026-10-01' }).where(eq(events.id, earlier.eventId));
      await tx.update(events).set({ event_date: '2026-10-15' }).where(eq(events.id, later.eventId));
      await tx.update(events).set({ event_date: '2026-10-01' }).where(eq(events.id, otherLeague.eventId));
      await tx.insert(event_players).values([
        { event_id: earlier.eventId, player_id: p0, putt_distance_ft: '25' },
        { event_id: later.eventId, player_id: p1, putt_distance_ft: '25' },
        { event_id: otherLeague.eventId, player_id: p2, putt_distance_ft: '25' },
        { event_id: sameDay.eventId, player_id: p3, putt_distance_ft: '25' },
      ]);

      const ids = await getNewEventPlayerIds(tx, tonight.eventId);
      expect(ids.sort()).toEqual(tonight.eventPlayerIds.slice(1).sort());
      expect(await getNewEventPlayerIds(tx, earlier.eventId)).toHaveLength(1);
      expect(await getNewEventPlayerIds(tx, later.eventId)).toHaveLength(0);
      expect(await getNewEventPlayerIds(tx, tonight.eventId, [tonight.eventPlayerIds[0], tonight.eventPlayerIds[1]]))
        .toEqual([tonight.eventPlayerIds[1]]);
    });
  });
});
