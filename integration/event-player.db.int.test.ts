import { eq } from 'drizzle-orm';
import { computePfaScores } from '@/lib/services/event-player';
import { getEventPlayer } from '@/lib/repositories/event-player-repository.db';
import { event_players, events, frame_results, leagues, league_player_settings, match_frames } from '@/lib/db/schema';
import { getPfaScoresBulk } from '@/lib/repositories/event-player-repository.db';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { seedEvent } from './db/seed';
import { entryZoneStamp } from '@/lib/repositories/frame-repository.db';

const db = createTestDb();
afterAll(() => closeDb(db));

describe('event-player Drizzle repository', () => {
  it('includes hand-entered frame history with a null bracket_match_id in PFA', async () => {
    await withRollback(db, async (tx) => {
      const first = await seedEvent(tx, { players: 1, status: 'completed' });
      const second = await seedEvent(tx, { players: 0, status: 'created', leagueId: first.leagueId });
      const [secondEntry] = await tx.insert(event_players).values({
        event_id: second.eventId,
        player_id: first.playerIds[0],
        putt_distance_ft: '25',
      }).returning({ id: event_players.id });

      const [historicalFrame] = await tx.insert(match_frames).values({
        bracket_match_id: null,
        frame_number: 1,
      }).returning({ id: match_frames.id });
      await tx.insert(frame_results).values({
        match_frame_id: historicalFrame.id,
        event_player_id: secondEntry.id,
        ...entryZoneStamp(secondEntry.id),
        bracket_match_id: null,
        putts_made: 3,
        points_earned: 4,
        order_in_frame: 1,
        recorded_at: new Date().toISOString(),
      });

      const scores = await getPfaScoresBulk(tx, first.playerIds, new Date('2025-01-01T00:00:00Z'), { leagueId: first.leagueId, puttDistanceFt: 20 });
      expect(scores.get(first.playerIds[0])).toEqual({ totalPutts: 3, frameCount: 1 });
    });
  });
});

it('shares only verified frames within one foot and keeps pool settings local', async () => {
  await withRollback(db, async tx => {
    const a = await seedEvent(tx, { players: 1, status: 'bracket' });
    const b = await seedEvent(tx, { players: 0 });
    const [playerId] = a.playerIds;
    await tx.update(leagues).set({ history_verified: true }).where(eq(leagues.id, a.leagueId));
    await tx.update(events).set({ putt_counts_reliable: false }).where(eq(events.id, a.eventId));
    const [entry] = await tx.insert(event_players).values({
      event_id: b.eventId, player_id: playerId, putt_distance_ft: '20',
    }).returning();
    await tx.insert(league_player_settings).values({
      league_id: b.leagueId, player_id: playerId, default_pool: 'A',
    });
    expect((await getEventPlayer(tx, a.eventId, a.eventPlayerIds[0])).player.default_pool).toBe('B');
    expect((await getEventPlayer(tx, b.eventId, entry.id)).player.default_pool).toBe('A');

    async function frame(id: string, distance: number, made: number, date?: string) {
      const [mf] = await tx.insert(match_frames).values({ frame_number: 1 }).returning();
      await tx.insert(frame_results).values({
        match_frame_id: mf.id, event_player_id: id, putt_distance_ft: String(distance),
        putts_made: made, points_earned: made === 3 ? 4 : made, order_in_frame: 1, recorded_at: date,
      });
    }
    const score = async (leagueId: string) =>
      (await computePfaScores(tx, [playerId], { leagueId, puttDistanceFt: 20 })).get(playerId);
    await frame(a.eventPlayerIds[0], 15, 0);
    await frame(a.eventPlayerIds[0], 21.01, 0);
    await frame(a.eventPlayerIds[0], 20, 3, '2001-01-01T00:00:00Z');
    expect(await score(b.leagueId)).toEqual({ score: 0, scoringMethod: 'default' });
    await frame(a.eventPlayerIds[0], 19, 3);
    await frame(a.eventPlayerIds[0], 21, 2);
    expect(await score(b.leagueId)).toMatchObject({ score: 2.5 });
    expect(await score(a.leagueId)).toMatchObject({ score: 1.25 });
    await frame(entry.id, 20, 1);
    expect(await score(a.leagueId)).toMatchObject({ score: 1.25 });
    expect(await score(b.leagueId)).toMatchObject({ score: 2 });
  });
});
