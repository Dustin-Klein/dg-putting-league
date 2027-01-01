import { eq, inArray } from 'drizzle-orm';
import { event_players, events, players, qualification_frames, qualification_rounds, team_members } from '@/lib/db/schema';
import {
  recordQualificationScoreDb,
  recordQualificationScoresDb,
  type PublicQualificationEventInfo,
} from '@/lib/services/qualification/qualification-service';
import type { Executor } from '@/lib/db/tx';
import { closeDb, createCountingTestDb, createTestDb, waitForBlockedBy, withRollback } from './db/harness';
import { cleanupLeague, getBracketSnapshot, getParticipantPlayers, seedBracket, seedEvent, type SeededEvent } from './db/seed';
import { entryZoneStamp } from '@/lib/repositories/frame-repository.db';
import { getEventPlayersQualificationStatus, getPaidEventPlayers, getQualificationFrameAggregations, getQualificationFramesBulk } from '@/lib/repositories/qualification-repository.db';
import { testUsers } from './db/users';
import { reopenRegistrationDb } from '@/lib/services/event/reopen-registration';
import { substituteTeamMemberDb } from '@/lib/services/team/substitution';
import { opponentId, playableMatches, playMatch } from './db/play';

const db = createTestDb(10);
const seeded: SeededEvent[] = [];

afterAll(async () => {
  for (const event of seeded) await cleanupLeague(db, event);
  await closeDb(db);
});

describe('qualification transactional scoring', () => {
  it('allows exactly one concurrent scorer to claim the last available frame slot', async () => {
    const seededEvent = await seedEvent(db, { players: 1, status: 'pre-bracket' });
    seeded.push(seededEvent);
    await db.update(events).set({
      qualification_round_enabled: true,
      qualification_frame_count: 3,
    }).where(eq(events.id, seededEvent.eventId));

    const [round] = await db.insert(qualification_rounds).values({
      event_id: seededEvent.eventId,
      frame_count: 3,
      status: 'in_progress',
    }).returning({ id: qualification_rounds.id });
    await db.insert(qualification_frames).values([
      {
        qualification_round_id: round.id,
        event_id: seededEvent.eventId,
        event_player_id: seededEvent.eventPlayerIds[0],
        ...entryZoneStamp(seededEvent.eventPlayerIds[0]),
        frame_number: 1,
        putts_made: 1,
        points_earned: 1,
      },
      // Legacy out-of-range data leaves two valid frame numbers competing for one count slot.
      {
        qualification_round_id: round.id,
        event_id: seededEvent.eventId,
        event_player_id: seededEvent.eventPlayerIds[0],
        ...entryZoneStamp(seededEvent.eventPlayerIds[0]),
        frame_number: 99,
        putts_made: 1,
        points_earned: 1,
      },
    ]);

    const event: PublicQualificationEventInfo = {
      id: seededEvent.eventId,
      event_date: '2026-10-08',
      location: 'Integration test',
      lane_count: 1,
      bonus_point_enabled: true,
      qualification_round_enabled: true,
      qualification_frame_count: 3,
      qualification_distance_ft: null, team_size: 2, team_assignment: 'random_pairing',
      status: 'pre-bracket',
    };
    const results = await Promise.allSettled([
      recordQualificationScoreDb(db, event, seededEvent.eventPlayerIds[0], 2, 2),
      recordQualificationScoreDb(db, event, seededEvent.eventPlayerIds[0], 3, 2),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const rows = await db.select().from(qualification_frames)
      .where(eq(qualification_frames.event_player_id, seededEvent.eventPlayerIds[0]));
    expect(rows).toHaveLength(3);
  });

});

describe('group qualification saves', () => {
  const counting = createCountingTestDb();
  afterAll(() => closeDb(counting.db));

  const eventInfo = (eventId: string, frameCount = 3): PublicQualificationEventInfo => ({
    id: eventId,
    event_date: '2026-10-08',
    location: 'Integration test',
    lane_count: 1,
    bonus_point_enabled: true,
    qualification_round_enabled: true,
    qualification_frame_count: frameCount,
    qualification_distance_ft: null, team_size: 2, team_assignment: 'random_pairing',
    status: 'pre-bracket',
  });

  async function seedQualificationEvent(
    ex: Parameters<Parameters<typeof withRollback>[1]>[0],
    players: number,
    frameCount = 3
  ) {
    const seededEvent = await seedEvent(ex, { players });
    await ex.update(events).set({ qualification_round_enabled: true, qualification_frame_count: frameCount })
      .where(eq(events.id, seededEvent.eventId));
    return seededEvent;
  }

  async function framesOf(ex: Parameters<Parameters<typeof withRollback>[1]>[0], ids: string[]) {
    return ex.select().from(qualification_frames).where(inArray(qualification_frames.event_player_id, ids));
  }

  it('skips a previously entered zero and keeps its recorder private in single and group frame histories', async () => {
    const users = testUsers();
    try {
      const admin = await users.create();
      await withRollback(db, async (tx) => {
        const { eventId, eventPlayerIds: [id] } = await seedQualificationEvent(tx, 1);
        const event = eventInfo(eventId);
        await recordQualificationScoreDb(tx, event, id, 2, 0);
        await tx.update(qualification_frames).set({ recorded_by: admin.id }).where(eq(qualification_frames.event_player_id, id));
        const result = await recordQualificationScoreDb(tx, event, id, 1, 2);
        expect(result.nextFrameNumber).toBe(3);
        expect(result.frames).toMatchObject([{ frame_number: 1 }, { frame_number: 2, putts_made: 0, recorded_by: null }]);
        const group = await getQualificationFramesBulk(tx, eventId, [id]);
        expect(group[id][1].recorded_by).toBeNull();
        const { results } = await recordQualificationScoresDb(tx, event, 1, [{ eventPlayerId: id, puttsMade: 3 }]);
        expect(results[0].frames).toMatchObject([
          { frame_number: 1, putts_made: 3 },
          { frame_number: 2, putts_made: 0, recorded_by: null },
        ]);
        expect(results[0].player).toMatchObject({ frames_completed: 2, total_points: 4 });
        expect((await framesOf(tx, [id])).find((f) => f.frame_number === 2)?.recorded_by).toBe(admin.id);
      });
    } finally {
      await users.cleanup();
    }
  });

  it('excludes A and B from qualification after A → B → C and reopening, preserving recorded totals', async () => {
    await withRollback(counting.db, async (tx) => {
      const { eventId, eventPlayerIds } = await seedBracket(tx, { teams: 4, laneCount: 2 });
      const [match] = playableMatches(await getBracketSnapshot(tx, eventId));
      const [a] = await getParticipantPlayers(tx, eventId, opponentId(match.opponent1)!);
      const [member] = await tx.select().from(team_members).where(eq(team_members.event_player_id, a));
      const [b, c] = await tx.insert(players).values([{ full_name: 'Sub B' }, { full_name: 'Sub C' }])
        .returning({ id: players.id });
      const swap = (outEventPlayerId: string, playerId: string) =>
        substituteTeamMemberDb(tx, eventId, member.team_id, null, { outEventPlayerId, playerId, reason: 'left_early' });
      await tx.update(events).set({ qualification_round_enabled: true, qualification_frame_count: 2 })
        .where(eq(events.id, eventId));
      const [round] = await tx.insert(qualification_rounds).values({ event_id: eventId, frame_count: 2, status: 'completed' })
        .returning({ id: qualification_rounds.id });
      const frames = (id: string) => [1, 2].map(frame_number => ({
        qualification_round_id: round.id, event_id: eventId, event_player_id: id,
        frame_number, putts_made: 2, points_earned: 2, ...entryZoneStamp(id),
      }));
      await tx.insert(qualification_frames).values(eventPlayerIds.flatMap(frames));
      const first = await swap(a, b.id);
      await playMatch(tx, eventId, match.id, 'opponent1');
      const second = await swap(first.inEventPlayerId, c.id);
      expect(second.outEntryRemoved).toBe(false);

      await reopenRegistrationDb(tx, eventId, { keepTeams: true, discardScores: true });
      const [former] = await tx.select().from(event_players).where(eq(event_players.id, first.inEventPlayerId));
      expect(former.payment_type).toBe('waived');
      const eligible = [...eventPlayerIds.filter(id => id !== a), second.inEventPlayerId].sort();
      const { total } = await counting.count(async () => {
        const roster = await getPaidEventPlayers(tx, eventId);
        expect(roster.map(p => p.id).sort()).toEqual(eligible);
      });
      expect(total).toBe(1);
      await tx.insert(qualification_frames).values(frames(second.inEventPlayerId));
      const selected = [second.inEventPlayerId, a];
      const saved = await framesOf(tx, selected);
      const unavailable = { name: 'NotFoundError', message: 'Event player not found' };
      await expect(recordQualificationScoreDb(tx, eventInfo(eventId), a, 1, 0)).rejects.toMatchObject(unavailable);
      await expect(recordQualificationScoresDb(tx, eventInfo(eventId), 1,
        selected.map(eventPlayerId => ({ eventPlayerId, puttsMade: 0 }))
      )).rejects.toMatchObject(unavailable);
      expect(await framesOf(tx, selected)).toEqual(expect.arrayContaining(saved));

      const status = await getEventPlayersQualificationStatus(tx, eventId);
      expect(status.map(p => p.event_player_id).sort()).toEqual(eligible);
      expect(status.every(p => p.is_complete)).toBe(true);
      expect((await getQualificationFrameAggregations(tx, eventId))[a]).toEqual({ count: 2, totalPoints: 4 });
    });
  });

  it('saves every player in a bounded number of statements, regardless of group size', async () => {
    const totals: number[] = [];
    for (const players of [2, 8]) {
      await withRollback(counting.db, async (tx) => {
        const seededEvent = await seedQualificationEvent(tx, players);
        const scores = seededEvent.eventPlayerIds.map((eventPlayerId, i) => ({ eventPlayerId, puttsMade: i % 4 }));

        const { total } = await counting.count(() =>
          recordQualificationScoresDb(tx, eventInfo(seededEvent.eventId), 1, scores)
        );
        totals.push(total);

        const rows = await framesOf(tx, seededEvent.eventPlayerIds);
        expect(rows).toHaveLength(players);
        expect(rows.map((r) => r.points_earned).sort()).toEqual(
          scores.map((s) => (s.puttsMade === 3 ? 4 : s.puttsMade)).sort()
        );
        const [round] = await tx.select().from(qualification_rounds).where(eq(qualification_rounds.event_id, seededEvent.eventId));
        expect(round.status).toBe('in_progress');
      });
    }
    expect(totals[1]).toBe(totals[0]);
  });

  it('returns each player\'s totals and overwrites the same frame on retry', async () => {
    await withRollback(counting.db, async (tx) => {
      const seededEvent = await seedQualificationEvent(tx, 2);
      const [a, b] = seededEvent.eventPlayerIds;
      const event = eventInfo(seededEvent.eventId);

      await recordQualificationScoresDb(tx, event, 1, [{ eventPlayerId: a, puttsMade: 3 }, { eventPlayerId: b, puttsMade: 1 }]);
      const { results } = await recordQualificationScoresDb(tx, event, 1, [
        { eventPlayerId: a, puttsMade: 2 },
        { eventPlayerId: b, puttsMade: 1 },
      ]);

      expect(results.map((r) => [r.player.event_player_id, r.frame.points_earned, r.player.total_points, r.player.frames_completed])).toEqual([
        [a, 2, 2, 1],
        [b, 1, 1, 1],
      ]);
      expect(await framesOf(tx, [a, b])).toHaveLength(2);
    });
  });

  it.each([
    ['an unpaid player', 'Player must be marked as paid'],
    ['a player from another event', 'Event player not found'],
    ['a player who finished every frame', 'has already completed all 1 qualification frames'],
  ])('rolls back the whole group for %s', async (scenario, message) => {
    await withRollback(counting.db, async (tx) => {
      const seededEvent = await seedQualificationEvent(tx, 3, 1);
      const [a, b, c] = seededEvent.eventPlayerIds;
      const event = eventInfo(seededEvent.eventId, 1);
      let last = c;
      if (scenario === 'an unpaid player') {
        await tx.update(event_players).set({ payment_type: null }).where(eq(event_players.id, c));
      } else if (scenario === 'a player from another event') {
        last = (await seedQualificationEvent(tx, 1)).eventPlayerIds[0];
      } else {
        await recordQualificationScoresDb(tx, event, 1, [{ eventPlayerId: c, puttsMade: 1 }]);
        // A different (out-of-range) frame number, so the limit applies rather than an overwrite.
        await tx.update(qualification_frames).set({ frame_number: 7 }).where(eq(qualification_frames.event_player_id, c));
      }

      await expect(
        recordQualificationScoresDb(tx, event, 1, [
          { eventPlayerId: a, puttsMade: 2 },
          { eventPlayerId: b, puttsMade: 2 },
          { eventPlayerId: last, puttsMade: 2 },
        ])
      ).rejects.toThrow(message);
      expect(await framesOf(tx, [a, b])).toHaveLength(0);
    });
  });

  it('rejects duplicate players and out-of-range frames', async () => {
    await withRollback(counting.db, async (tx) => {
      const seededEvent = await seedQualificationEvent(tx, 1);
      const [a] = seededEvent.eventPlayerIds;
      const event = eventInfo(seededEvent.eventId);
      await expect(
        recordQualificationScoresDb(tx, event, 1, [{ eventPlayerId: a, puttsMade: 1 }, { eventPlayerId: a, puttsMade: 2 }])
      ).rejects.toThrow('only once');
      await expect(recordQualificationScoresDb(tx, event, 4, [{ eventPlayerId: a, puttsMade: 1 }])).rejects.toThrow(
        'Frame number must be between 1 and 3'
      );
    });
  });

  it('serializes with single-player saves on the last free frame slot', async () => {
    const seededEvent = await seedEvent(db, { players: 2 });
    seeded.push(seededEvent);
    await db.update(events).set({ qualification_round_enabled: true, qualification_frame_count: 1 })
      .where(eq(events.id, seededEvent.eventId));
    const [a, b] = seededEvent.eventPlayerIds;
    const event = eventInfo(seededEvent.eventId, 1);

    const results = await Promise.allSettled([
      recordQualificationScoresDb(db, event, 1, [{ eventPlayerId: a, puttsMade: 1 }, { eventPlayerId: b, puttsMade: 1 }]),
      recordQualificationScoreDb(db, event, a, 1, 3),
    ]);

    // Both succeed (same frame: the later write wins), and a stays at one frame.
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    const rows = await db.select().from(qualification_frames).where(eq(qualification_frames.event_player_id, a));
    expect(rows).toHaveLength(1);
  });

  it('rejects a save once bracket play has started, even with an earlier authorization', async () => {
    await withRollback(counting.db, async (tx) => {
      const seededEvent = await seedQualificationEvent(tx, 2);
      const [a, b] = seededEvent.eventPlayerIds;
      // Authorized while the event was in qualification; bracket play started since.
      const event = eventInfo(seededEvent.eventId);
      await tx.update(events).set({ status: 'bracket' }).where(eq(events.id, seededEvent.eventId));

      await expect(
        recordQualificationScoresDb(tx, event, 1, [{ eventPlayerId: a, puttsMade: 1 }, { eventPlayerId: b, puttsMade: 1 }])
      ).rejects.toThrow('Event is not accepting qualification scores');
      await expect(recordQualificationScoreDb(tx, event, a, 1, 1)).rejects.toThrow(
        'Event is not accepting qualification scores'
      );
      expect(await framesOf(tx, [a, b])).toHaveLength(0);
    });
  });
});

describe('shared distance on screen', () => {
  const changed = { name: 'ConflictError', message: 'Everyone now putts from 24.5 ft. Nothing was saved, so enter this frame again.' };
  const missing = { name: 'ConflictError', message: "Reload this page to see tonight's putting distance" };

  async function seedShared(ex: Executor, distance: string | null) {
    const event = await seedEvent(ex, { players: 2, status: 'pre-bracket' });
    await ex.update(events).set({
      qualification_round_enabled: true, qualification_frame_count: 3, qualification_distance_ft: distance,
    }).where(eq(events.id, event.eventId));
    return event;
  }
  const writers = {
    group: (ex: Executor, e: SeededEvent, shown?: number | null) => recordQualificationScoresDb(ex, { id: e.eventId }, 1,
      e.eventPlayerIds.map(eventPlayerId => ({ eventPlayerId, puttsMade: 2 })), shown),
    single: (ex: Executor, e: SeededEvent, shown?: number | null) =>
      recordQualificationScoreDb(ex, { id: e.eventId }, e.eventPlayerIds[0], 1, 2, shown),
  };
  const written = async (ex: Executor, { eventId }: SeededEvent) => [
    ...await ex.select().from(qualification_rounds).where(eq(qualification_rounds.event_id, eventId)),
    ...await ex.select().from(qualification_frames).where(eq(qualification_frames.event_id, eventId)),
  ];

  it.each(['group', 'single'] as const)('refuses a stale or missing distance and writes nothing (%s)', (kind) =>
    withRollback(db, async (tx) => {
      const event = await seedShared(tx, '24.50');
      await expect(writers[kind](tx, event, 27)).rejects.toMatchObject(changed);
      await expect(writers[kind](tx, event, null)).rejects.toMatchObject(changed);
      await expect(writers[kind](tx, event)).rejects.toMatchObject(missing);
      expect(await written(tx, event)).toEqual([]);
      await writers[kind](tx, event, 24.5);
      expect(await written(tx, event)).not.toEqual([]);
    }));

  it.each(['group', 'single'] as const)('ignores the distance on an event without a shared one (%s)', (kind) =>
    withRollback(db, async (tx) => {
      const event = await seedShared(tx, null);
      for (const shown of [undefined, null, 27]) await writers[kind](tx, event, shown);
      const frames = await tx.select().from(qualification_frames).where(eq(qualification_frames.event_id, event.eventId));
      expect(frames).toHaveLength(kind === 'group' ? 2 : 1);
    }));

  it.each(['group', 'single'] as const)('refuses a save that waited for the distance to change (%s)', async (kind) => {
    const event = await seedShared(db, '27');
    seeded.push(event);
    let save!: Promise<unknown>;
    await db.transaction(async (tx) => {
      await tx.update(events).set({ qualification_distance_ft: '24.50' }).where(eq(events.id, event.eventId));
      save = writers[kind](db, event, 27).then(() => 'saved', (error: unknown) => error);
      await waitForBlockedBy(tx);
    });
    expect(await save).toMatchObject(changed);
    expect(await written(db, event)).toEqual([]);
  });
});
