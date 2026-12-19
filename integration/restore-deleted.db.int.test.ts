import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import postgres from 'postgres';
import { desc, eq, sql } from 'drizzle-orm';
import { deletion_copies, events, frame_results, league_admins, leagues, match_frames, players,
  player_zone_evaluations, player_zone_periods, qualification_rounds } from '@/lib/db/schema';
import type { Tx } from '@/lib/db/tx';
import { deleteEventTx } from '@/lib/services/event/event-service';
import { deleteLeagueTx, lockLeagueForDelete } from '@/lib/services/league/league-service';
import { restore } from '@/tools/restore-deleted/restore';
import { closeDb, createTestDb, TEST_DATABASE_URL, withRollback } from './db/harness';
import { cleanupLeague, seedBracket, seedEvent } from './db/seed';

const db = createTestDb();
const actor = randomUUID();
const apply = { apply: true };
afterAll(() => closeDb(db));

async function remove(tx: Tx, target: string, league = false) {
  if (league) await deleteLeagueTx(tx, await lockLeagueForDelete(tx, target), actor);
  else await deleteEventTx(tx, target, actor);
  const [copy] = await tx.select().from(deletion_copies).where(eq(deletion_copies.target_id, target))
    .orderBy(desc(deletion_copies.id));
  return copy.id;
}

it.each(['event', 'league'])('restores exact rows for a completed handicap %s copy', kind =>
  withRollback(db, async tx => {
    const { eventId, leagueId, playerIds } = await seedBracket(tx, { teams: 4 });
    await tx.update(events).set({ status: 'completed', handicap_enabled: true }).where(eq(events.id, eventId));
    const player = { league_id: leagueId, player_id: playerIds[0], zone: 2 };
    const [period] = await tx.insert(player_zone_periods).values({
      ...player, distance_ft: '25', start_reason: 'initial', started_by_event_id: eventId,
    }).returning();
    await tx.insert(player_zone_evaluations).values({
      ...player, event_id: eventId, zone_period_id: period.id, stats: {}, decision: 'stay', eligible: true, applied: false,
    });
    const league = kind === 'league';
    if (league) {
      const child = await seedEvent(tx, { leagueId, players: 1 });
      await tx.update(events).set({ parent_event_id: eventId, link_type: 'second_chance' }).where(eq(events.id, child.eventId));
    }
    const target = league ? leagueId : eventId;
    const id = await remove(tx, target, league);
    await restore(tx, id);
    expect(await tx.select().from(events).where(eq(events.id, eventId))).toHaveLength(0);
    await restore(tx, id, apply);
    await expect(restore(tx, id, apply)).rejects.toThrow(/^\w+ [\w-]+ already restored or id already taken$/);
    expect(await tx.select().from(player_zone_periods).where(eq(player_zone_periods.id, period.id))).toEqual([period]);
    const again = await remove(tx, target, league);
    const differences = await tx.execute(sql`select a.key from putting_league.deletion_copies x,
      putting_league.deletion_copies y, jsonb_each(x.rows) a
      where x.id = ${id} and y.id = ${again} and not
        (a.value @> (y.rows -> a.key) and a.value <@ (y.rows -> a.key))`);
    expect(differences).toEqual([]);
  }));

it.each([true, false])('shares a hand-entered frame across leagues (reverse %s)', reverse =>
  withRollback(db, async tx => {
    const seeds = [await seedEvent(tx, { players: 1 }), await seedEvent(tx, { players: 1 })];
    const [frame] = await tx.insert(match_frames).values({ frame_number: 1 }).returning();
    await tx.insert(frame_results).values(seeds.map((s, i) => ({
      match_frame_id: frame.id, event_player_id: s.eventPlayerIds[0], order_in_frame: i + 1,
      putts_made: 1, points_earned: 1, putt_distance_ft: '25',
    })));
    const ids = [await remove(tx, seeds[0].leagueId, true), await remove(tx, seeds[1].leagueId, true)];
    if (reverse) ids.reverse();
    await restore(tx, ids[0], apply);
    const linked = await alterCopy(tx, ids[1], sql`jsonb_set(rows, '{match_frames,0,bracket_match_id}', '1')`);
    await expect(restore(tx, linked, apply)).rejects.toThrow('match_frames: 1');
    const older = await alterCopy(tx, ids[1], sql`rows #- '{match_frames,0,is_overtime}'`);
    expect(await restore(tx, older, apply)).toContain('Skipped shared match frames: 1');
    expect(await tx.select().from(frame_results).where(eq(frame_results.match_frame_id, frame.id))).toHaveLength(2);
  }));

it('reports name and multiple code conflicts together and applies both overrides', () =>
  withRollback(db, async tx => {
    const a = await seedEvent(tx, { players: 0 });
    const b = await seedEvent(tx, { leagueId: a.leagueId, players: 0 });
    const [{ name, city }] = await tx.select().from(leagues).where(eq(leagues.id, a.leagueId));
    const id = await remove(tx, a.leagueId, true);
    const [replacement] = await tx.insert(leagues).values({ name, city }).returning();
    for (const seed of [a,b]) {
      const other = await seedEvent(tx, { leagueId: replacement.id, players: 0 });
      await tx.update(events).set({ access_code: seed.accessCode }).where(eq(events.id, other.eventId));
    }
    const error = await restore(tx, id, apply).catch(e => e);
    for (const token of ['--league-name', a.accessCode, b.accessCode]) expect(error.message).toContain(token);
    expect(await tx.select().from(leagues).where(eq(leagues.id, a.leagueId))).toHaveLength(0);
    const codes = new Map([a,b].map(s => [s.accessCode, randomUUID()]));
    await restore(tx, id, { ...apply, leagueName: name + ' new', codes });
    expect(await tx.select().from(leagues).where(eq(leagues.id, a.leagueId))).toMatchObject([{ name: name + ' new' }]);
    const restored = await tx.select().from(events).where(eq(events.league_id, a.leagueId));
    expect(restored.map(e => e.access_code).sort()).toEqual([...codes.values()].sort());
  }));

it('refuses a replacement second chance, missing parent, missing league and missing players', () =>
  withRollback(db, async tx => {
    const { eventId, leagueId } = await seedEvent(tx, { players: 0 });
    async function child() {
      const seed = await seedEvent(tx, { leagueId, players: 2 });
      await tx.update(events).set({ parent_event_id: eventId, link_type: 'second_chance' }).where(eq(events.id, seed.eventId));
      return seed;
    }
    const seed = await child();
    const id = await remove(tx, seed.eventId);
    await child();
    await expect(restore(tx, id, apply)).rejects.toThrow('replacement');
    const leagueCopy = await remove(tx, leagueId, true);
    const [league] = await tx.select().from(deletion_copies).where(eq(deletion_copies.id, leagueCopy));
    const [nested] = await tx.execute(sql`insert into putting_league.deletion_copies
      (kind, target_id, deleted_by, label, rows) select 'event', gen_random_uuid(), deleted_by,
      'Newest event copy', rows from putting_league.deletion_copies where id = ${leagueCopy} returning id`);
    for (const player of seed.playerIds) await tx.delete(players).where(eq(players.id, player));
    const error = await restore(tx, id, apply).catch(e => e);
    expect(error.message).toContain(`Restore league ${leagueId} first (copy #${leagueCopy} ${league.label})`);
    expect(error.message).toContain(`Restore main event ${eventId} first (copy #${nested.id} Newest event copy)`);
    const orphan = await alterCopy(tx, id, sql`jsonb_set(rows, '{events,0,parent_event_id}', to_jsonb(gen_random_uuid()))`);
    await expect(restore(tx, orphan)).rejects.toThrow(/Restore main event .*no copy exists/);
    for (const token of seed.playerIds) expect(error.message).toContain(token);
    expect(await tx.select().from(events).where(eq(events.id, seed.eventId))).toHaveLength(0);
  }));

async function alterCopy(tx: Tx, id: number, change: ReturnType<typeof sql>) {
  const [copy] = await tx.execute<{ id: number }>(sql`insert into putting_league.deletion_copies
    (kind, target_id, deleted_by, label, rows) select kind, target_id, deleted_by, label, ${change}
    from putting_league.deletion_copies where id = ${id} returning id`);
  return copy.id;
}

it('uses the database default when a league copy predates updated_at', () => withRollback(db, async tx => {
  const { leagueId } = await seedEvent(tx, { players: 0 });
  const id = await remove(tx, leagueId, true);
  const older = await alterCopy(tx, id, sql`rows #- '{leagues,0,updated_at}'`);
  const report = await restore(tx, older, apply);
  const [league] = await tx.select().from(leagues).where(eq(leagues.id, leagueId));
  expect(league.updated_at).toEqual(expect.any(String));
  expect(report).toContain('leagues.updated_at is newer than this copy, using its default');
}));

it('checks schema drift and rolls back a late constraint failure', () => withRollback(db, async tx => {
  const seed = await seedEvent(tx, { players: 1 });
  const id = await remove(tx, seed.eventId);
  const removed = await alterCopy(tx, id, sql`jsonb_set(rows, '{events,0,obsolete}', '1')`);
  await expect(restore(tx, removed, apply)).rejects.toThrow('obsolete');
  const unknown = await alterCopy(tx, id, sql`rows || '{"old_table":[]}'::jsonb`);
  await expect(restore(tx, unknown)).rejects.toThrow('old_table');
  for (const key of ['events', 'zone_period_references']) {
    const incomplete = await alterCopy(tx, id, sql`rows - ${key}::text`);
    await expect(restore(tx, incomplete)).rejects.toThrow('Incomplete');
  }
  const required = await alterCopy(tx, id, sql`rows #- '{events,0,lane_count}'`);
  await expect(restore(tx, required, apply)).rejects.toThrow('No default');
  const broken = await alterCopy(tx, id, sql`jsonb_set(rows, '{event_players,0,event_id}', to_jsonb(gen_random_uuid()))`);
  await expect(restore(tx, broken, apply)).rejects.toThrow();
  expect(await tx.select().from(events).where(eq(events.id, seed.eventId))).toHaveLength(0);
  const older = await alterCopy(tx, id, sql`(rows #- '{events,0,bonus_point_enabled}' #- '{events,0,location}') - 'lane_loans'`);
  const report = await restore(tx, older, apply);
  expect(report.filter(line => line.includes('events.location'))).toEqual(['events.location is newer than this copy, restoring as NULL']);
  expect(report).toContain('lane_loans is newer than this copy, treating as empty');
  expect(await tx.select().from(events).where(eq(events.id, seed.eventId)))
    .toMatchObject([{ location: null, bonus_point_enabled: true }]);
}));

it('skips a missing owner and clears a missing scorer', () => withRollback(db, async tx => {
  const { eventId, leagueId } = await seedEvent(tx, { players: 0 });
  await tx.insert(qualification_rounds).values({ event_id: eventId });
  const id = await remove(tx, leagueId, true);
  const changed = await alterCopy(tx, id, sql`jsonb_set(jsonb_set(rows, '{league_admins}',
    jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'league_id', ${leagueId}::uuid,
      'user_id', ${actor}::uuid, 'role', 'owner', 'created_at', now()))),
    '{qualification_rounds,0,created_by}', to_jsonb(${actor}::uuid))`);
  const report = (await restore(tx, changed, apply)).join('\n');
  for (const token of ['Skipped admin', 'Cleared', 'no owner']) expect(report).toContain(token);
  expect(report).toMatch(/Warning: league has no owner$/);
  expect(await tx.select().from(league_admins).where(eq(league_admins.league_id, leagueId))).toHaveLength(0);
  expect(await tx.select().from(qualification_rounds).where(eq(qualification_rounds.event_id, eventId)))
    .toMatchObject([{ created_by: null }]);
}));

it('lists, dry runs, applies and refuses a second apply through npm', async () => {
  const seed = await seedEvent(db, { players: 0 });
  const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
  try {
    const id = String(await db.transaction(tx => remove(tx, seed.eventId)));
    const run = (...args: string[]) => execFileSync('npm', ['run', '--silent', 'restore:deleted', '--', ...args],
      { env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL }, encoding: 'utf8', stdio: 'pipe' });
    expect(run()).toContain(id + ' ');
    expect(run(id)).toContain('Dry run rolled back');
    expect(await db.select().from(events).where(eq(events.id, seed.eventId))).toHaveLength(0);
    const next = randomUUID();
    const pair = ` ${seed.accessCode.toUpperCase()} = ${next.toUpperCase()} `;
    expect(() => run(id, '--access-code', pair, '--access-code', `${seed.accessCode}=another`)).toThrow('npm run restore:deleted');
    expect(run(id, '--access-code', pair, '--apply')).toContain('Restored');
    expect(await db.select().from(events).where(eq(events.id, seed.eventId))).toMatchObject([{ access_code: next }]);
    expect(() => run(id, '--apply')).toThrow('id already taken');
  } finally {
    await admin`delete from putting_league.deletion_copies where target_id = ${seed.eventId}`;
    await admin.end();
    await cleanupLeague(db, seed);
  }
});

it('keeps a zone reference claimed since deletion', () => withRollback(db, async tx => {
  const seed = await seedEvent(tx, { players: 1 });
  const other = await seedEvent(tx, { players: 0, leagueId: seed.leagueId });
  const [period] = await tx.insert(player_zone_periods).values({
    league_id: seed.leagueId, player_id: seed.playerIds[0], zone: 2,
    distance_ft: '25', start_reason: 'initial', started_by_event_id: seed.eventId,
  }).returning();
  const id = await remove(tx, seed.eventId);
  await tx.update(player_zone_periods).set({ started_by_event_id: other.eventId }).where(eq(player_zone_periods.id, period.id));
  expect(await restore(tx, id, apply)).toContain('Zone references restored: 0, skipped: 1');
  expect(await tx.select().from(player_zone_periods).where(eq(player_zone_periods.id, period.id)))
    .toMatchObject([{ started_by_event_id: other.eventId }]);
}));
