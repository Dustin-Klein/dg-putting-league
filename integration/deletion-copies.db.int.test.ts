import postgres from 'postgres';
import { eq, sql } from 'drizzle-orm';
import { _createDbForTests } from '@/lib/db/client';
import {
  deletion_copies, event_players, event_status, events, frame_results, lane_loans, lanes, league_admins,
  league_handicap_settings, league_handicap_zones, league_player_settings, leagues, match_frames, player_zone_periods,
  second_chance_declines,
} from '@/lib/db/schema';
import { lockEvent, lockLeagueHandicap, type Executor } from '@/lib/db/tx';
import { ConflictError, ForbiddenError, InternalError } from '@/lib/errors';
import { eventTables, leagueTables, saveDeletionCopy } from '@/lib/repositories/deletion-copy-repository.db';
import { deleteEvent } from '@/lib/services/event';
import { deleteLeague } from '@/lib/services/league';
import { deleteSiteEvent, deleteSiteLeague } from '@/lib/services/site-admin/oversight';
import { closeDb, createTestDb, TEST_DATABASE_URL, withRollback } from './db/harness';
import { cleanupLeague, seedEvent } from './db/seed';
import { testUsers } from './db/users';

const db = createTestDb();
const users = testUsers();
const mockAuth: { user?: { id: string }; pg?: Executor } = {};
jest.mock('@/lib/services/auth', () => ({
  authorizeEventAdmin: async () => mockAuth,
  authorizeLeagueOwner: async () => mockAuth,
  authorizeSiteAdmin: async () => mockAuth,
}));

beforeAll(async () => { mockAuth.user = await users.create(); });
afterAll(async () => { await users.cleanup(); await closeDb(db); });

it.each(['event', 'league'])('covers all foreign keys into the %s copy', async kind => {
  const tables: readonly string[] = kind === 'event' ? eventTables : leagueTables;
  const keys = await db.execute<{ parent: string; child: string; conname: string }>(sql`
    select p.relname as parent, c.relname as child, k.conname from pg_constraint k
    join pg_class p on p.oid = k.confrelid join pg_class c on c.oid = k.conrelid
    where k.contype = 'f' and p.relnamespace = 'putting_league'::regnamespace`);
  expect(keys.filter(k => tables.includes(k.parent) && !tables.includes(k.child)
    && !(kind === 'event' && k.conname === 'player_zone_periods_started_by_event_id_fkey'))).toEqual([]);
});

describe.each(['coordinator', 'site'])('%s deletion', path => {
  it('copies the league, started second chance and loan together', async () => {
    await withRollback(db, async tx => {
      mockAuth.pg = tx;
      const actor = mockAuth.user!.id;
      const { leagueId, eventId, playerIds } = await seedEvent(tx, { status: 'bracket', players: 1 });
      const child = await seedEvent(tx, { leagueId, status: 'bracket', players: 0 });
      await tx.update(events).set({ parent_event_id: eventId, link_type: 'second_chance' }).where(eq(events.id, child.eventId));
      const [lane] = await tx.insert(lanes).values({ event_id: child.eventId, label: '1' }).returning();
      const loan = { lane_id: lane.id, from_event_id: eventId, to_event_id: child.eventId };
      await tx.insert(lane_loans).values(loan);
      const decline = { event_id: child.eventId, player_id: playerIds[0] };
      await tx.insert(second_chance_declines).values(decline);
      const league = { league_id: leagueId };
      const player = { ...league, player_id: playerIds[0] };
      await tx.insert(league_admins).values({ ...league, user_id: actor, role: 'owner' });
      await tx.insert(league_handicap_settings).values({ ...league, enabled: true });
      await tx.insert(league_handicap_zones).values({ ...league, zone: 2, distance_ft: '25' });
      await tx.insert(league_player_settings).values({ ...player, default_pool: 'A' });
      await tx.insert(player_zone_periods).values({
        ...player, zone: 2, distance_ft: '25', start_reason: 'initial', started_by_event_id: eventId,
      });
      const [{ name }] = await tx.select().from(leagues).where(eq(leagues.id, leagueId));
      if (path === 'site') {
        await tx.execute(sql`insert into putting_league.site_admins (user_id) values (${actor})`);
        await deleteSiteLeague(leagueId.toUpperCase(), { confirmName: name, reason: 'organizer_request' });
      } else {
        await deleteLeague(leagueId.toUpperCase());
      }
      expect(await tx.select().from(leagues).where(eq(leagues.id, leagueId))).toEqual([]);
      expect(await tx.select().from(deletion_copies).where(eq(deletion_copies.target_id, leagueId)))
        .toMatchObject([{ kind: 'league', deleted_by: actor, label: name, rows: {
          leagues: [{ id: leagueId }], league_admins: [{ user_id: actor, role: 'owner' }],
          league_handicap_settings: [{ enabled: true }], league_handicap_zones: [{ zone: 2 }],
          league_player_settings: [{ ...player, default_pool: 'A' }], player_zone_periods: [{ started_by_event_id: eventId }],
          events: expect.arrayContaining([expect.objectContaining({ id: eventId }),
            expect.objectContaining({ id: child.eventId, parent_event_id: eventId, status: 'bracket' })]),
          lanes: [{ id: lane.id }], lane_loans: [loan], second_chance_declines: [decline],
        } }]);
    });
  });

  it.each(event_status.enumValues)('copies a %s event once', async status => {
    await withRollback(db, async tx => {
      mockAuth.pg = tx;
      const { eventId, accessCode } = await seedEvent(tx, { status, players: 1 });
      if (path === 'site') {
        await tx.execute(sql`insert into putting_league.site_admins (user_id) values (${mockAuth.user!.id})`);
        await deleteSiteEvent(eventId, { confirmDate: '2026-10-08', reason: 'organizer_request' });
      } else {
        await deleteEvent(eventId);
      }
      expect(await tx.select().from(events).where(eq(events.id, eventId))).toEqual([]);
      expect(await tx.select().from(deletion_copies).where(eq(deletion_copies.target_id, eventId)))
        .toMatchObject([{
          kind: 'event', deleted_by: mockAuth.user!.id, label: expect.stringContaining(' · 2026-10-08'),
          rows: { events: [{ id: eventId, status, access_code: accessCode }], event_players: [{ payment_type: 'cash' }] },
        }]);
    });
  });
});

it.each(['demotion', 'creation'])('rechecks after concurrent %s while waiting for an event', async change => {
  const seed = await seedEvent(db, { players: 0 });
  const { leagueId } = seed;
  const waiting = Promise.withResolvers<void>();
  const pendingDb = _createDbForTests(TEST_DATABASE_URL, {
    onQuery(query) { if (query.includes('pg_advisory_xact_lock')) waiting.resolve(); },
  });
  try {
    await db.insert(league_admins).values({ league_id: leagueId, user_id: mockAuth.user!.id, role: 'owner' });
    let pending!: Promise<void>;
    await db.transaction(async tx => {
      await lockEvent(tx, seed.eventId);
      pending = withRollback(pendingDb, async other => {
        mockAuth.pg = other;
        await deleteLeague(leagueId);
      });
      await Promise.race([waiting.promise, pending]);
      if (change === 'demotion') {
        await tx.update(league_admins).set({ role: 'admin' }).where(eq(league_admins.league_id, leagueId));
      } else {
        await lockLeagueHandicap(tx, leagueId);
        await seedEvent(tx, { leagueId, players: 0 });
      }
    });
    await expect(pending).rejects.toThrow(change === 'demotion' ? ForbiddenError : ConflictError);
  } finally {
    await closeDb(pendingDb);
    await cleanupLeague(db, seed);
  }
});

it('rolls the copy back with the deletion', async () => {
  await withRollback(db, async tx => {
    const { eventId } = await seedEvent(tx, { players: 1 });
    await expect(tx.transaction(async inner => {
      mockAuth.pg = inner;
      await deleteEvent(eventId);
      throw new Error('abort');
    })).rejects.toThrow('abort');
    expect(await tx.select().from(deletion_copies).where(eq(deletion_copies.target_id, eventId))).toEqual([]);
    expect(await tx.select().from(events).where(eq(events.id, eventId))).toHaveLength(1);
  });
});

it('holds the payment row until the delete transaction ends', async () => {
  const seed = await seedEvent(db, { players: 1 });
  try {
    await withRollback(db, async tx => {
      await saveDeletionCopy(tx, {
        kind: 'event', targetId: seed.eventId, actorId: mockAuth.user!.id, label: 'Test', eventIds: [seed.eventId],
      });
      await expect(db.transaction(async other => {
        await other.execute(sql`set local lock_timeout = '200ms'`);
        await other.update(event_players).set({ payment_type: 'electronic' }).where(eq(event_players.id, seed.eventPlayerIds[0]));
      })).rejects.toMatchObject({ cause: { code: '55P03' } });
    });
  } finally {
    await cleanupLeague(db, seed);
  }
});

it('allows another event to score against a surviving period on its own frame during deletion', async () => {
  const seed = await seedEvent(db, { players: 1 });
  const frames: string[] = [];
  try {
    const other = await seedEvent(db, { leagueId: seed.leagueId, players: 2 });
    seed.playerIds.push(...other.playerIds);
    const [period] = await db.insert(player_zone_periods).values({
      player_id: other.playerIds[1], league_id: seed.leagueId, zone: 1, distance_ft: '25',
      start_reason: 'initial', started_by_event_id: seed.eventId,
    }).returning();
    const [frame, exclusive] = await db.insert(match_frames).values([{ frame_number: 1 }, { frame_number: 2 }]).returning();
    frames.push(frame.id, exclusive.id);
    const score = { match_frame_id: frame.id, putts_made: 1, points_earned: 1, putt_distance_ft: '25' };
    await db.insert(frame_results).values([
      { ...score, match_frame_id: exclusive.id, event_player_id: seed.eventPlayerIds[0], order_in_frame: 1 },
      { ...score, event_player_id: other.eventPlayerIds[0], order_in_frame: 2 },
    ]);
    await withRollback(db, async tx => {
      await saveDeletionCopy(tx, {
        kind: 'event', targetId: seed.eventId, actorId: mockAuth.user!.id, label: 'Test', eventIds: [seed.eventId],
      });
      const insertScore = (frameId: string) => withRollback(db, async scorer => {
        await scorer.execute(sql`set local lock_timeout = '200ms'`);
        await scorer.insert(frame_results).values({
          ...score, match_frame_id: frameId, event_player_id: other.eventPlayerIds[1], order_in_frame: 3, zone_period_id: period.id,
        });
      });
      await insertScore(frame.id);
      await expect(insertScore(exclusive.id)).rejects.toMatchObject({ cause: { code: '55P03' } });
    });
  } finally {
    for (const id of frames) await db.delete(match_frames).where(eq(match_frames.id, id));
    await cleanupLeague(db, seed);
  }
});

it('deletes events in different leagues sharing an unlinked frame concurrently', async () => {
  const { seeds, frame } = await db.transaction(async tx => {
    const seeds = [await seedEvent(tx, { players: 1 }), await seedEvent(tx, { players: 1 })];
    const [frame] = await tx.insert(match_frames).values({ frame_number: 1 }).returning();
    await tx.insert(frame_results).values(seeds.map((seed, i) => ({
      match_frame_id: frame.id, event_player_id: seed.eventPlayerIds[0], order_in_frame: i + 1,
      putts_made: 1, points_earned: 1, putt_distance_ft: '25',
    })));
    return { seeds, frame };
  });
  try {
    mockAuth.pg = db;
    const deletes = await Promise.allSettled(seeds.map(seed => deleteEvent(seed.eventId)));
    expect(deletes).toEqual(seeds.map(() => ({ status: 'fulfilled', value: undefined })));
    for (const seed of seeds) {
      expect(await db.select().from(deletion_copies).where(eq(deletion_copies.target_id, seed.eventId)))
        .toMatchObject([{ rows: {
          match_frames: [{ id: frame.id }],
          frame_results: [{ match_frame_id: frame.id, event_player_id: seed.eventPlayerIds[0] }],
        } }]);
    }
    expect(await db.select().from(match_frames).where(eq(match_frames.id, frame.id))).toEqual([]);
  } finally {
    const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
    try {
      await admin`delete from putting_league.deletion_copies
        where deleted_by = ${mockAuth.user!.id} and kind = 'event'
        and target_id in ${admin(seeds.map(seed => seed.eventId))}`;
    } finally {
      await admin.end();
      await db.delete(match_frames).where(eq(match_frames.id, frame.id));
      for (const seed of seeds) await cleanupLeague(db, seed);
    }
  }
});

it('reports only the SQLSTATE when inserting a sensitive copy fails', async () => {
  await withRollback(db, async tx => {
    const { eventId } = await seedEvent(tx, { players: 1 });
    const failure = tx.transaction(inner => saveDeletionCopy(inner, {
      kind: 'event', targetId: eventId, actorId: 'invalid-uuid', label: 'Test', eventIds: [eventId],
    }));
    await expect(failure).rejects.toBeInstanceOf(InternalError);
    await expect(failure).rejects.toHaveProperty('message', 'Failed to save deletion copy (22P02)');
    await expect(failure).rejects.not.toHaveProperty('cause');
  });
});
