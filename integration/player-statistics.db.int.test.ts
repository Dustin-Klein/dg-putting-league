jest.mock('@/lib/services/auth', () => ({
  authorizePublicRead: jest.fn(),
  getViewer: jest.fn(),
}));

import { and, eq, inArray } from 'drizzle-orm';
import {
  bracket_match,
  bracket_participant,
  event_players,
  events,
  frame_results,
  league_player_settings,
  match_frames,
  players,
  team_members,
  teams,
} from '@/lib/db/schema';
import { authorizePublicRead, getViewer } from '@/lib/services/auth';
import { updateEventSettingsTx } from '@/lib/services/event/event-service';
import { getPlayerProfile } from '@/lib/services/player-statistics/player-statistics-service';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { playOutBracket } from './db/play';
import { seedBracket, seedEvent, seedLeague, type Opponent } from './db/seed';
import { entryZoneStamp } from '@/lib/repositories/frame-repository.db';

const db = createTestDb();
afterAll(() => closeDb(db));

describe('player statistics profile', () => {
  it('only shows settings for leagues with visible player entries', async () => {
    await withRollback(db, async (tx) => {
      (authorizePublicRead as jest.Mock).mockReturnValue({ pg: tx });
      (getViewer as jest.Mock).mockResolvedValue(null);
      const visible = await seedEvent(tx, { players: 1, status: 'bracket' });
      const hidden = await seedEvent(tx, { players: 0, status: 'created' });
      const idle = await seedLeague(tx);
      const playerId = visible.playerIds[0];
      const [player] = await tx.select({ number: players.player_number })
        .from(players).where(eq(players.id, playerId));
      await tx.insert(league_player_settings).values([
        { league_id: visible.leagueId, player_id: playerId, default_pool: 'B' },
        { league_id: hidden.leagueId, player_id: playerId, default_pool: 'A' },
        { league_id: idle.leagueId, player_id: playerId, default_pool: 'A' },
      ]);

      const expected = [{ leagueId: visible.leagueId, defaultPool: 'B' }];
      expect((await getPlayerProfile(player.number)).leagues).toMatchObject(expected);
      await tx.insert(event_players).values({
        event_id: hidden.eventId, player_id: playerId, payment_type: 'cash', putt_distance_ft: '25',
      });
      expect((await getPlayerProfile(player.number)).leagues).toMatchObject(expected);
    });
  });

  it('loads completed results, historical frames, and hides created events', async () => {
    await withRollback(db, async (tx) => {
      (authorizePublicRead as jest.Mock).mockReturnValue({ pg: tx });
      (getViewer as jest.Mock).mockResolvedValue(null);

      const event = await seedBracket(tx, { teams: 4, doubleGrandFinal: false });
      const targetEventPlayerId = event.eventPlayerIds[0];
      const [target] = await tx
        .select({
          teamId: team_members.team_id,
          participantId: bracket_participant.id,
          playerNumber: players.player_number,
        })
        .from(team_members)
        .innerJoin(
          bracket_participant,
          eq(bracket_participant.team_id, team_members.team_id)
        )
        .innerJoin(event_players, eq(event_players.id, team_members.event_player_id))
        .innerJoin(players, eq(players.id, event_players.player_id))
        .where(eq(team_members.event_player_id, targetEventPlayerId));
      if (!target) throw new Error('Target participant was not seeded');

      await playOutBracket(tx, event.eventId, (match) => {
        const opponent1 = match.opponent1 as Opponent;
        return opponent1?.id === target.participantId ? 'opponent1' : 'opponent2';
      });
      await updateEventSettingsTx(tx, event.eventId, { status: 'completed' });

      const [historicalFrame] = await tx
        .insert(match_frames)
        .values({ bracket_match_id: null, frame_number: 99 })
        .returning({ id: match_frames.id });
      await tx.insert(frame_results).values({
        match_frame_id: historicalFrame.id,
        event_player_id: targetEventPlayerId,
        ...entryZoneStamp(targetEventPlayerId),
        bracket_match_id: null,
        putts_made: 2,
        points_earned: 2,
        order_in_frame: 1,
      });

      const privateEvent = await seedEvent(tx, {
        players: 0,
        status: 'created',
        leagueId: event.leagueId,
      });
      await tx.insert(event_players).values({
        event_id: privateEvent.eventId,
        player_id: event.playerIds[0],
        payment_type: 'cash',
        putt_distance_ft: '25',
      });
      await tx
        .update(players)
        .set({ email: 'private@example.com' })
        .where(eq(players.id, event.playerIds[0]));

      const completedMatches = await tx
        .select({ opponent1: bracket_match.opponent1, opponent2: bracket_match.opponent2 })
        .from(bracket_match)
        .where(and(eq(bracket_match.event_id, event.eventId), inArray(bracket_match.status, [4, 5])));
      const expectedRecord = completedMatches.reduce(
        (record, row) => {
          const opponent = [row.opponent1, row.opponent2]
            .map((value) => value as Opponent)
            .find((value) => value?.id === target.participantId);
          if (opponent?.result === 'win') record.wins++;
          if (opponent?.result === 'loss') record.losses++;
          return record;
        },
        { wins: 0, losses: 0 }
      );
      const targetFrames = await tx
        .select({ points: frame_results.points_earned, made: frame_results.putts_made, matchId: frame_results.bracket_match_id })
        .from(frame_results)
        .where(eq(frame_results.event_player_id, targetEventPlayerId));
      const expectedAverage =
        targetFrames.reduce((sum, frame) => sum + frame.points, 0) / targetFrames.length;

      const profile = await getPlayerProfile(target.playerNumber);

      expect(profile.player.email).toBeUndefined();
      expect(profile.player).not.toHaveProperty("default_pool");
      expect(profile.leagues).toMatchObject([{ leagueId: event.leagueId, eventsPlayed: 1, defaultPool: null }]);
      expect(profile.leagues[0].perFrameAverage).toBeCloseTo(expectedAverage);
      expect(profile.makeRateByDistance).toEqual([{
        distanceFt: 25, puttsAttempted: targetFrames.length * 3,
        puttsMade: targetFrames.reduce((sum, frame) => sum + frame.made, 0),
      }]);
      expect(profile.statistics.eventsPlayed).toBe(1);
      expect(profile.statistics.totalWins).toBe(expectedRecord.wins);
      expect(profile.statistics.totalLosses).toBe(expectedRecord.losses);
      expect(profile.statistics.perFrameAverage).toBeCloseTo(expectedAverage);
      expect(targetFrames.some((frame) => frame.matchId === null)).toBe(true);
      expect(profile.eventHistory).toHaveLength(1);
      expect(profile.eventHistory[0]).toMatchObject({
        eventId: event.eventId,
        placement: 1,
        wins: expectedRecord.wins,
        losses: expectedRecord.losses,
      });
      expect(profile.ongoingEvents).toEqual([]);
      expect(profile.eventHistory.some((history) => history.eventId === privateEvent.eventId)).toBe(false);
    });
  });

  it('lists teammates with their numbers in slot order, and none for singles or hidden events', async () => {
    await withRollback(db, async (tx) => {
      (authorizePublicRead as jest.Mock).mockReturnValue({ pg: tx });
      (getViewer as jest.Mock).mockResolvedValue(null);
      const visible = await seedEvent(tx, { players: 4, status: 'bracket' });
      const hidden = await seedEvent(tx, { players: 1, status: 'created', leagueId: visible.leagueId });
      const [hiddenEntry] = await tx.insert(event_players).values({
        event_id: hidden.eventId, player_id: visible.playerIds[0], payment_type: 'cash', putt_distance_ft: '25',
      }).returning({ id: event_players.id });
      const [trio, solo, hiddenPair] = await tx.insert(teams).values([
        { event_id: visible.eventId, seed: 1, pool_combo: 'trio' },
        { event_id: visible.eventId, seed: 2, pool_combo: 'solo' },
        { event_id: hidden.eventId, seed: 1, pool_combo: 'pair' },
      ]).returning({ id: teams.id });
      await tx.insert(team_members).values([
        { team_id: trio.id, event_player_id: visible.eventPlayerIds[1], slot: 3 },
        { team_id: trio.id, event_player_id: visible.eventPlayerIds[0], slot: 2 },
        { team_id: trio.id, event_player_id: visible.eventPlayerIds[2], slot: 1 },
        { team_id: solo.id, event_player_id: visible.eventPlayerIds[3], slot: 1 },
        { team_id: hiddenPair.id, event_player_id: hiddenEntry.id, slot: 1 },
        { team_id: hiddenPair.id, event_player_id: hidden.eventPlayerIds[0], slot: 2 },
      ]);
      const rows = await tx.select({ id: players.id, number: players.player_number })
        .from(players).where(inArray(players.id, visible.playerIds));
      const number = (i: number) => rows.find((row) => row.id === visible.playerIds[i])!.number;
      const [, second, third] = visible.playerNames;

      const { ongoingEvents } = await getPlayerProfile(number(0));
      expect(ongoingEvents).toHaveLength(1);
      expect(ongoingEvents[0]).toMatchObject({
        eventId: visible.eventId,
        teammateName: `${third} & ${second}`,
        teammates: [{ name: third, player_number: number(2) }, { name: second, player_number: number(1) }],
      });
      expect((await getPlayerProfile(number(3))).ongoingEvents).toMatchObject([{ teammateName: null, teammates: [] }]);

      await tx.update(events).set({ status: 'completed' }).where(eq(events.id, visible.eventId));
      expect((await getPlayerProfile(number(0))).eventHistory[0].teammates).toEqual(ongoingEvents[0].teammates);
    });
  });
});
