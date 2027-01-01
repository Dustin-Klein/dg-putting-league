/**
 * Starting-zone suggestions & confirmations (qualification-flow Stage C, Tasks 11-12)
 * against real Postgres: decision 7 ("no zone record"), decision 8 (suggestions from putts
 * made, not points), decision 9 (confirmed zone stands after score correction), revision
 * sensitivity to 0 frames, unpaid/substituted-out exclusions, event gates, deletion-copy
 * compatibility, and two-connection concurrency races in both commit orders.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  event_players,
  event_zone_distances,
  events,
  league_handicap_settings,
  league_handicap_zones,
  player_zone_periods,
  players,
  qualification_frames,
  qualification_rounds,
  team_member_substitutions,
  teams,
} from '@/lib/db/schema';
import { withTransaction, type Executor } from '@/lib/db/tx';
import { deleteEventTx, startBracket, startBracketPlay, updateEventSettingsTx } from '@/lib/services/event/event-service';
import { reopenRegistrationDb } from '@/lib/services/event/reopen-registration';
import { refreshEntrySnapshots } from '@/lib/services/handicap/snapshot';
import { confirmStartingZones, getStartingZoneSuggestions } from '@/lib/services/handicap/starting-zones';
import { seedPlayerZones, setPlayerZone } from '@/lib/services/handicap/zone-service';
import {
  recordQualificationScoresDb,
  saveEntryQualification,
} from '@/lib/services/qualification/qualification-service';
import { restoreCopyTx } from '@/lib/services/site-admin/restore';
import { updateEventPlayerPayment } from '@/lib/repositories/event-player-repository.db';
import { entryZoneStamp } from '@/lib/repositories/frame-repository.db';
import { DEFAULT_HANDICAP_SETTINGS, type HandicapSettings } from '@/lib/types/handicap';
import { closeDb, createTestDb, waitForBlockedBy, withRollback } from './db/harness';
import { playOutBracket } from './db/play';
import { buildDeterministicPairings, cleanupLeague, seedLeague, type SeededEvent } from './db/seed';
import { testUsers } from './db/users';

const mockAuth: { pg?: Executor; userId?: string } = {};
jest.mock('@/lib/services/auth', () => ({
  authorizeEventAdmin: async () => ({ user: { id: mockAuth.userId }, event: {}, pg: mockAuth.pg }),
  authorizeLeagueAdmin: async () => ({ user: { id: mockAuth.userId }, pg: mockAuth.pg }),
}));

const db = createTestDb();
const users = testUsers();
let adminId: string;

beforeAll(async () => {
  adminId = (await users.create()).id;
  mockAuth.userId = adminId;
});

afterAll(async () => {
  await users.cleanup();
  await closeDb(db);
});

async function enableHandicaps(ex: Executor, leagueId: string, overrides: Partial<HandicapSettings> = {}) {
  const s = { ...DEFAULT_HANDICAP_SETTINGS, enabled: true, ...overrides };
  await ex.insert(league_handicap_settings).values({
    league_id: leagueId,
    enabled: s.enabled,
    default_zone: s.default_zone,
    demote_below_pct: String(s.demote_below_pct),
    promote_above_pct: String(s.promote_above_pct),
    min_putts: s.min_putts,
    min_matches: s.min_matches,
    window_putts: s.window_putts,
    count_qualification_putts: s.count_qualification_putts,
    auto_demote_enabled: s.auto_demote_enabled,
  });
  await ex.insert(league_handicap_zones).values([
    { league_id: leagueId, zone: 1, distance_ft: '21' },
    { league_id: leagueId, zone: 2, distance_ft: '27' },
    { league_id: leagueId, zone: 3, distance_ft: '33' },
  ]);
}

async function createPlayers(
  ex: Executor,
  specs: Array<{ name: string; email?: string | null }>
): Promise<string[]> {
  const suffix = randomUUID().slice(0, 8);
  const rows = await ex.insert(players)
    .values(specs.map((spec) => ({
      full_name: `${spec.name} ${suffix}`,
      email: spec.email ?? null,
    })))
    .returning({ id: players.id });
  return rows.map((row) => row.id);
}

interface SeedNightOpts {
  handicap?: boolean;
  status?: 'created' | 'pre-bracket' | 'bracket' | 'completed';
  qualificationEnabled?: boolean;
  qualificationDistanceFt?: number | null;
  qualificationFrameCount?: number;
  bonusPointEnabled?: boolean;
  distances?: [number, number, number];
  paid?: boolean;
}

async function createNight(
  ex: Executor,
  leagueId: string,
  playerIds: string[],
  opts: SeedNightOpts = {}
): Promise<SeededEvent> {
  const handicap = opts.handicap ?? true;
  const accessCode = `sz${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const [event] = await ex.insert(events).values({
    league_id: leagueId,
    event_date: '2026-10-15',
    location: 'Starting zones test',
    lane_count: 2,
    putt_distance_ft: '20',
    access_code: accessCode,
    status: opts.status ?? 'pre-bracket',
    double_grand_final: false,
    handicap_enabled: handicap,
    bonus_point_enabled: opts.bonusPointEnabled ?? true,
    qualification_round_enabled: opts.qualificationEnabled ?? true,
    qualification_frame_count: opts.qualificationFrameCount ?? 5,
    qualification_distance_ft: opts.qualificationDistanceFt === undefined
      ? (handicap ? '27.00' : '20.00')
      : opts.qualificationDistanceFt === null
        ? null
        : String(opts.qualificationDistanceFt),
    entry_fee_per_player: null,
    admin_fees: null,
    admin_fee_per_player: null,
    payout_pool_override: null,
  }).returning({ id: events.id });

  if (handicap) {
    const [d1, d2, d3] = opts.distances ?? [21, 27, 33];
    await ex.insert(event_zone_distances).values([
      { event_id: event.id, zone: 1, distance_ft: String(d1) },
      { event_id: event.id, zone: 2, distance_ft: String(d2) },
      { event_id: event.id, zone: 3, distance_ft: String(d3) },
    ]);
  }

  const entries = playerIds.length === 0 ? [] : await ex.insert(event_players)
    .values(playerIds.map((player_id) => ({
      event_id: event.id,
      player_id,
      payment_type: (opts.paid ?? true) ? 'cash' : null,
      putt_distance_ft: '20',
    })))
    .returning({ id: event_players.id, player_id: event_players.player_id });

  await withTransaction(ex, (tx) => refreshEntrySnapshots(tx, event.id));

  const byPlayer = new Map(entries.map((entry) => [entry.player_id, entry.id]));
  const nameRows = playerIds.length === 0 ? [] : await ex.select({ id: players.id, full_name: players.full_name })
    .from(players);
  const nameById = new Map(nameRows.map((row) => [row.id, row.full_name]));

  return {
    leagueId,
    eventId: event.id,
    accessCode,
    eventPlayerIds: playerIds.map((id) => byPlayer.get(id)!),
    playerIds,
    playerNames: playerIds.map((id) => nameById.get(id) ?? ''),
  };
}

async function recordFrames(
  ex: Executor,
  eventId: string,
  eventPlayerId: string,
  puttsByFrame: number[],
  shownDistanceFt?: number | null
) {
  for (let i = 0; i < puttsByFrame.length; i++) {
    await recordQualificationScoresDb(
      ex,
      { id: eventId },
      i + 1,
      [{ eventPlayerId, puttsMade: puttsByFrame[i] }],
      shownDistanceFt
    );
  }
}

async function addPeriodStampedQualFrame(ex: Executor, eventId: string, eventPlayerId: string, puttsMade = 2) {
  let [round] = await ex.select().from(qualification_rounds).where(eq(qualification_rounds.event_id, eventId));
  if (!round) {
    [round] = await ex.insert(qualification_rounds).values({ event_id: eventId, frame_count: 5 }).returning();
  }
  await ex.insert(qualification_frames).values({
    qualification_round_id: round.id,
    event_id: eventId,
    event_player_id: eventPlayerId,
    ...entryZoneStamp(eventPlayerId),
    frame_number: 1,
    putts_made: puttsMade,
    points_earned: puttsMade,
  });
}

async function openPeriodOf(ex: Executor, leagueId: string, playerId: string) {
  const [row] = await ex.select().from(player_zone_periods).where(and(
    eq(player_zone_periods.league_id, leagueId),
    eq(player_zone_periods.player_id, playerId),
    isNull(player_zone_periods.ended_at)
  ));
  return row;
}

async function entryRowOf(ex: Executor, eventPlayerId: string) {
  const [row] = await ex.select().from(event_players).where(eq(event_players.id, eventPlayerId));
  return row;
}

function confirmOf(
  candidate: { event_player_id: string; revision: string; current_zone: number; confirmed: boolean },
  zone: number
) {
  return {
    event_player_id: candidate.event_player_id,
    zone,
    revision: candidate.revision,
    expected_zone: candidate.current_zone,
    expected_confirmed: candidate.confirmed,
  };
}

describe('getStartingZoneSuggestions', () => {
  it('lists a player with only one-distance history in the same league', () => withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const { leagueId } = await seedLeague(tx);
    await enableHandicaps(tx, leagueId);
    const ids = await createPlayers(tx, [
      { name: 'OneDist A' }, { name: 'OneDist B' }, { name: 'OneDist C' }, { name: 'OneDist D' },
    ]);

    // Prior completed one-distance event with both qualification frames and bracket frames.
    const oneDist = await createNight(tx, leagueId, ids, { handicap: false, qualificationDistanceFt: 20 });
    await recordFrames(tx, oneDist.eventId, oneDist.eventPlayerIds[0], [3, 3, 3, 3, 3], 20);
    const { poolAssignments, teamPairings } = buildDeterministicPairings(oneDist);
    await startBracket(tx, oneDist.eventId, poolAssignments, teamPairings);
    await playOutBracket(tx, oneDist.eventId, () => 'opponent1');
    await withTransaction(tx, (inner) => updateEventSettingsTx(inner, oneDist.eventId, { status: 'completed' }));

    // Tonight is their first zone night.
    const tonight = await createNight(tx, leagueId, [ids[0]], { qualificationDistanceFt: 27 });
    await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[0], [3, 3, 2, 2, 2], 27);

    const result = await getStartingZoneSuggestions(tonight.eventId);
    expect(result.qualification_distance_ft).toBe(27);
    expect(result.players).toHaveLength(1);
    expect(result.players[0]).toMatchObject({
      event_player_id: tonight.eventPlayerIds[0],
      player_id: ids[0],
      frames_completed: 5,
      frames_required: 5,
      putts_made: 12,
      putts_attempted: 15,
      current_zone: 2,
      suggested_zone: 3,
      confirmed: false,
      score_changed: false,
    });
  }));

  it('lists a player with only shared qualifying frames and uses putts made rather than bonus points', () => withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const { leagueId } = await seedLeague(tx);
    await enableHandicaps(tx, leagueId);
    const [playerId] = await createPlayers(tx, [{ name: 'Shared Only' }]);

    // Another unstarted shared-distance zone night where the player also qualified.
    const earlier = await createNight(tx, leagueId, [playerId], { qualificationDistanceFt: 27 });
    await recordFrames(tx, earlier.eventId, earlier.eventPlayerIds[0], [3, 3, 3, 3, 3], 27);

    // Tonight: bonus points enabled. 3+3+3+1+1 = 11 putts made (73.33% -> stay in Zone 2),
    // but 4+4+4+1+1 = 14 points (which would look like >75% if points were used).
    const tonight = await createNight(tx, leagueId, [playerId], {
      qualificationDistanceFt: 27,
      bonusPointEnabled: true,
    });
    await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[0], [3, 3, 3, 1, 1], 27);

    const result = await getStartingZoneSuggestions(tonight.eventId);
    expect(result.players).toHaveLength(1);
    expect(result.players[0]).toMatchObject({
      player_id: playerId,
      frames_completed: 5,
      frames_required: 5,
      putts_made: 11,
      putts_attempted: 15,
      current_zone: 2,
      suggested_zone: 2,
      confirmed: false,
      score_changed: false,
    });
  }));

  it('does not list a player with older qualifying frames stamped with the period', () => withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const { leagueId } = await seedLeague(tx);
    await enableHandicaps(tx, leagueId);
    const [stampedPlayer, freshPlayer] = await createPlayers(tx, [{ name: 'Older Qual' }, { name: 'Fresh' }]);

    // Older zone night (qualification_distance_ft IS NULL) still in pre-bracket, with a stamped qualifying frame.
    const legacy = await createNight(tx, leagueId, [stampedPlayer], { qualificationDistanceFt: null });
    await addPeriodStampedQualFrame(tx, legacy.eventId, legacy.eventPlayerIds[0], 2);

    const tonight = await createNight(tx, leagueId, [stampedPlayer, freshPlayer], { qualificationDistanceFt: 27 });
    const result = await getStartingZoneSuggestions(tonight.eventId);
    expect(result.players.map((p) => p.player_id)).toEqual([freshPlayer]);
  }));

  it('does not list a player with zone bracket frames', () => withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const { leagueId } = await seedLeague(tx);
    await enableHandicaps(tx, leagueId);
    const ids = await createPlayers(tx, [
      { name: 'Bracket P1' }, { name: 'Bracket P2' }, { name: 'Bracket P3' }, { name: 'Bracket P4' }, { name: 'New P5' },
    ]);

    const prior = await createNight(tx, leagueId, ids.slice(0, 4), { qualificationDistanceFt: 27 });
    const { poolAssignments, teamPairings } = buildDeterministicPairings(prior);
    await startBracket(tx, prior.eventId, poolAssignments, teamPairings);
    await playOutBracket(tx, prior.eventId, () => 'opponent1');
    // Without its entry snapshots, only the stamps on the frames link this event to the periods.
    await tx.update(event_players).set({ zone_period_id: null }).where(eq(event_players.event_id, prior.eventId));

    const tonight = await createNight(tx, leagueId, [ids[0], ids[4]], { qualificationDistanceFt: 27 });
    const result = await getStartingZoneSuggestions(tonight.eventId);
    expect(result.players.map((p) => p.player_id)).toEqual([ids[4]]);
  }));

  it('does not list a player whose open period is snapshotted by a bracket event even with zero frames', () => withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const { leagueId } = await seedLeague(tx);
    await enableHandicaps(tx, leagueId);
    const ids = await createPlayers(tx, [
      { name: 'Started P1' }, { name: 'Started P2' }, { name: 'Started P3' }, { name: 'Started P4' }, { name: 'Fresh P5' },
    ]);

    // Bracket started (status = 'bracket'), zero bracket frames recorded yet.
    const started = await createNight(tx, leagueId, ids.slice(0, 4), { qualificationDistanceFt: 27 });
    const { poolAssignments, teamPairings } = buildDeterministicPairings(started);
    await startBracket(tx, started.eventId, poolAssignments, teamPairings);

    const tonight = await createNight(tx, leagueId, [ids[0], ids[4]], { qualificationDistanceFt: 27 });
    const result = await getStartingZoneSuggestions(tonight.eventId);
    expect(result.players.map((p) => p.player_id)).toEqual([ids[4]]);
  }));

  it('does not list a player with an organizer-chosen starting zone (seeded or manual)', () => withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const { leagueId } = await seedLeague(tx);
    await enableHandicaps(tx, leagueId);
    const [seededId, manualId, freshId] = await createPlayers(tx, [
      { name: 'Seeded' }, { name: 'Manual' }, { name: 'Fresh' },
    ]);

    // Organizer-seeded initial zone (before putting in this league).
    await seedPlayerZones(leagueId, [{ player_id: seededId, zone: 3 }], 'Seeded from winter league');
    // Organizer manually set zone after player exists in league.
    const tonight = await createNight(tx, leagueId, [seededId, manualId, freshId], { qualificationDistanceFt: 27 });
    await setPlayerZone(leagueId, manualId, 1, 'Admin override');

    const result = await getStartingZoneSuggestions(tonight.eventId);
    expect(result.players.map((p) => p.player_id)).toEqual([freshId]);
  }));

  it('returns null suggestion until finished and changes revision when a 0 frame is recorded', () => withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const { leagueId } = await seedLeague(tx);
    await enableHandicaps(tx, leagueId);
    const [playerId] = await createPlayers(tx, [{ name: 'InProgress' }]);

    const tonight = await createNight(tx, leagueId, [playerId], {
      qualificationDistanceFt: 27,
      qualificationFrameCount: 5,
    });

    // Before any qualification round exists: still listed with 0/5 and null suggestion.
    const initial = await getStartingZoneSuggestions(tonight.eventId);
    expect(initial.players).toHaveLength(1);
    expect(initial.players[0]).toMatchObject({
      frames_completed: 0,
      frames_required: 5,
      putts_made: 0,
      putts_attempted: 0,
      suggested_zone: null,
      confirmed: false,
      score_changed: false,
    });
    const rev0 = initial.players[0].revision;
    expect(await tx.select().from(qualification_rounds).where(eq(qualification_rounds.event_id, tonight.eventId)))
      .toHaveLength(0);

    // Record 4 frames of 3 putts (12/12 = 100%, still incomplete -> suggested_zone remains null).
    await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[0], [3, 3, 3, 3], 27);
    const afterFour = await getStartingZoneSuggestions(tonight.eventId);
    expect(afterFour.players[0]).toMatchObject({
      frames_completed: 4,
      frames_required: 5,
      putts_made: 12,
      putts_attempted: 12,
      suggested_zone: null,
    });
    const rev4 = afterFour.players[0].revision;
    expect(rev4).not.toBe(rev0);

    // Record frame 5 as 0 putts -> revision changes AND suggestion becomes Zone 3 (12/15 = 80%).
    await recordQualificationScoresDb(
      tx,
      { id: tonight.eventId },
      5,
      [{ eventPlayerId: tonight.eventPlayerIds[0], puttsMade: 0 }],
      27
    );
    const afterFive = await getStartingZoneSuggestions(tonight.eventId);
    expect(afterFive.players[0]).toMatchObject({
      frames_completed: 5,
      frames_required: 5,
      putts_made: 12,
      putts_attempted: 15,
      suggested_zone: 3,
    });
    expect(afterFive.players[0].revision).not.toBe(rev4);
  }));

  it('uses league thresholds and tonight event distances', () => withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const { leagueId } = await seedLeague(tx);
    await enableHandicaps(tx, leagueId, { promote_above_pct: 60, demote_below_pct: 40 });
    const [highId, midId, lowId] = await createPlayers(tx, [
      { name: 'A High' }, { name: 'B Mid' }, { name: 'C Low' },
    ]);

    // Tonight's distances shifted indoors (18 / 24 / 30 ft) with shared qualifying at 24 ft (Zone 2).
    const tonight = await createNight(tx, leagueId, [highId, midId, lowId], {
      qualificationDistanceFt: 24,
      distances: [18, 24, 30],
    });
    await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[0], [2, 2, 2, 2, 2], 24); // 10/15 = 66.67% > 60 -> Zone 3
    await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[1], [2, 2, 2, 2, 1], 24); // 9/15 = 60% -> Zone 2
    await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[2], [1, 1, 1, 1, 1], 24); // 5/15 = 33.33% < 40 -> Zone 1

    const result = await getStartingZoneSuggestions(tonight.eventId);
    expect(result.qualification_distance_ft).toBe(24);
    expect(result.zones).toEqual([
      { zone: 1, distance_ft: 18 },
      { zone: 2, distance_ft: 24 },
      { zone: 3, distance_ft: 30 },
    ]);
    expect(result.players.map((p) => ({ id: p.player_id, zone: p.suggested_zone }))).toEqual([
      { id: highId, zone: 3 },
      { id: midId, zone: 2 },
      { id: lowId, zone: 1 },
    ]);
  }));

  it('leaves out unpaid and substituted-out players, and never leaks private fields', () => withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const { leagueId } = await seedLeague(tx);
    await enableHandicaps(tx, leagueId);
    const [paidId, unpaidId, subOutId, subInId] = await createPlayers(tx, [
      { name: 'Paid', email: 'paid-secret@example.com' },
      { name: 'Unpaid', email: 'unpaid-secret@example.com' },
      { name: 'SubOut', email: 'subout-secret@example.com' },
      { name: 'SubIn', email: 'subin-secret@example.com' },
    ]);

    const tonight = await createNight(tx, leagueId, [paidId, unpaidId, subOutId, subInId], {
      qualificationDistanceFt: 27,
    });
    await tx.update(event_players).set({ payment_type: null }).where(eq(event_players.id, tonight.eventPlayerIds[1]));

    const [team] = await tx.insert(teams).values({ event_id: tonight.eventId }).returning();
    await tx.insert(team_member_substitutions).values({
      event_id: tonight.eventId,
      team_id: team.id,
      slot: 1,
      out_player_id: subOutId,
      out_event_player_id: tonight.eventPlayerIds[2],
      in_event_player_id: tonight.eventPlayerIds[3],
      reason: 'left_early',
      created_by: adminId,
    });

    const result = await getStartingZoneSuggestions(tonight.eventId);
    expect(result.players.map((p) => p.player_id).sort()).toEqual([paidId, subInId].sort());

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('secret@example.com');
    expect(serialized).not.toContain(tonight.accessCode);
    expect(serialized).not.toContain(adminId);
  }));

  it.each([
    ['one-distance event', { handicap: false, qualificationDistanceFt: 20, status: 'pre-bracket' as const }],
    ['older zone night without shared distance', { handicap: true, qualificationDistanceFt: null, status: 'pre-bracket' as const }],
    ['zone night with qualification off', { handicap: true, qualificationEnabled: false, qualificationDistanceFt: 27, status: 'pre-bracket' as const }],
    ['event in created', { handicap: true, qualificationDistanceFt: 27, status: 'created' as const }],
    ['event in bracket', { handicap: true, qualificationDistanceFt: 27, status: 'bracket' as const }],
    ['event in completed', { handicap: true, qualificationDistanceFt: 27, status: 'completed' as const }],
  ])('returns an empty list for %s', (_label, opts) => withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const { leagueId } = await seedLeague(tx);
    await enableHandicaps(tx, leagueId);
    const [playerId] = await createPlayers(tx, [{ name: 'Gate Test' }]);

    const night = await createNight(tx, leagueId, [playerId], opts);
    expect(await getStartingZoneSuggestions(night.eventId)).toEqual({
      event_id: night.eventId,
      qualification_distance_ft: null,
      zones: [],
      players: [],
    });
  }));
});

describe('confirmStartingZones', () => {
  it('saves the confirmed zone to the league period, tonight, and other unstarted entries, with started_by_event_id null', () =>
    withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const { leagueId } = await seedLeague(tx);
      await enableHandicaps(tx, leagueId);
      const [playerId] = await createPlayers(tx, [{ name: 'Confirmed P1' }]);

      const tonight = await createNight(tx, leagueId, [playerId], {
        qualificationDistanceFt: 27,
        distances: [20, 26, 32],
      });
      const upcoming = await createNight(tx, leagueId, [playerId], {
        status: 'created',
        qualificationDistanceFt: 27,
        distances: [21, 27, 33],
      });
      await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[0], [3, 3, 2, 2, 2], 27);

      const before = await getStartingZoneSuggestions(tonight.eventId);
      const [candidate] = before.players;
      expect(candidate).toMatchObject({ current_zone: 2, suggested_zone: 3, confirmed: false, score_changed: false });

      const after = await confirmStartingZones(tonight.eventId, [confirmOf(candidate, 3)]);

      expect(after.players).toHaveLength(1);
      expect(after.players[0]).toMatchObject({
        event_player_id: candidate.event_player_id,
        current_zone: 3,
        suggested_zone: 3,
        confirmed: true,
        score_changed: false,
      });

      const period = await openPeriodOf(tx, leagueId, playerId);
      expect(period).toMatchObject({
        zone: 3,
        distance_ft: '33.00',
        start_reason: 'initial',
        started_by_user: adminId,
        started_by_event_id: null,
        note: '12 of 15 from 27 ft',
      });
      expect(await entryRowOf(tx, tonight.eventPlayerIds[0])).toMatchObject({
        zone: 3,
        putt_distance_ft: '32.00',
        starting_zone_revision: candidate.revision,
      });
      expect(await entryRowOf(tx, upcoming.eventPlayerIds[0])).toMatchObject({
        zone: 3,
        putt_distance_ft: '33.00',
        starting_zone_revision: null,
      });
    }));

  it('saves a same-zone choice as confirmed and allows re-confirming until bracket start', () =>
    withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const { leagueId } = await seedLeague(tx);
      await enableHandicaps(tx, leagueId);
      const [playerId] = await createPlayers(tx, [{ name: 'SameZone' }]);

      const tonight = await createNight(tx, leagueId, [playerId], { qualificationDistanceFt: 27 });
      await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[0], [2, 2, 2, 2, 3], 27); // 11 of 15

      const [candidate] = (await getStartingZoneSuggestions(tonight.eventId)).players;
      expect(candidate).toMatchObject({ current_zone: 2, suggested_zone: 2, confirmed: false });

      const first = await confirmStartingZones(tonight.eventId, [confirmOf(candidate, 2)]);
      expect(first.players[0]).toMatchObject({ current_zone: 2, confirmed: true, score_changed: false });
      expect(await openPeriodOf(tx, leagueId, playerId)).toMatchObject({
        zone: 2,
        started_by_user: adminId,
        started_by_event_id: null,
        note: '11 of 15 from 27 ft',
      });

      // Organizer can still change their mind before bracket start using the refreshed state.
      const second = await confirmStartingZones(tonight.eventId, [confirmOf(first.players[0], 3)]);
      expect(second.players[0]).toMatchObject({ current_zone: 3, confirmed: true, score_changed: false });
      expect(await entryRowOf(tx, tonight.eventPlayerIds[0])).toMatchObject({ zone: 3, putt_distance_ft: '33.00' });
    }));

  it('does not make a confirmation at one event look confirmed at another event', () =>
    withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const { leagueId } = await seedLeague(tx);
      await enableHandicaps(tx, leagueId);
      const [playerId] = await createPlayers(tx, [{ name: 'TwoNights' }]);

      const night1 = await createNight(tx, leagueId, [playerId], { qualificationDistanceFt: 27 });
      const night2 = await createNight(tx, leagueId, [playerId], { qualificationDistanceFt: 27 });
      await recordFrames(tx, night1.eventId, night1.eventPlayerIds[0], [3, 3, 2, 2, 2], 27);
      await recordFrames(tx, night2.eventId, night2.eventPlayerIds[0], [1, 1, 1, 1, 1], 27);

      const [c1] = (await getStartingZoneSuggestions(night1.eventId)).players;
      const [c2] = (await getStartingZoneSuggestions(night2.eventId)).players;

      await confirmStartingZones(night1.eventId, [confirmOf(c1, 3)]);

      expect((await getStartingZoneSuggestions(night1.eventId)).players).toMatchObject([
        { player_id: playerId, confirmed: true, current_zone: 3 },
      ]);
      expect((await getStartingZoneSuggestions(night2.eventId)).players).toEqual([]);
      await expect(confirmStartingZones(night2.eventId, [confirmOf(c2, 1)])).rejects.toMatchObject({ name: 'ConflictError' });
    }));

  it('keeps the confirmed zone after a later score correction and reports score_changed with the new suggestion', () =>
    withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const { leagueId } = await seedLeague(tx);
      await enableHandicaps(tx, leagueId);
      const [playerId] = await createPlayers(tx, [{ name: 'Corrected' }]);

      const tonight = await createNight(tx, leagueId, [playerId], { qualificationDistanceFt: 27 });
      await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[0], [3, 3, 2, 2, 2], 27); // 12/15 -> Zone 3

      const [before] = (await getStartingZoneSuggestions(tonight.eventId)).players;
      await confirmStartingZones(tonight.eventId, [confirmOf(before, 3)]);

      // Admin corrects scores down to 6/15 (suggests Zone 1), confirmed Zone 3 stands.
      await saveEntryQualification(
        tonight.eventId,
        tonight.eventPlayerIds[0],
        [
          { frameNumber: 1, puttsMade: 1, expectedPuttsMade: 3 },
          { frameNumber: 2, puttsMade: 1, expectedPuttsMade: 3 },
          { frameNumber: 3, puttsMade: 1, expectedPuttsMade: 2 },
          { frameNumber: 4, puttsMade: 1, expectedPuttsMade: 2 },
        ],
        27
      );

      const afterCorrection = await getStartingZoneSuggestions(tonight.eventId);
      expect(afterCorrection.players).toHaveLength(1);
      expect(afterCorrection.players[0]).toMatchObject({
        current_zone: 3,
        suggested_zone: 1,
        putts_made: 6,
        putts_attempted: 15,
        confirmed: true,
        score_changed: true,
      });
      expect(afterCorrection.players[0].revision).not.toBe(before.revision);
      expect(await openPeriodOf(tx, leagueId, playerId)).toMatchObject({ zone: 3 });

      // Stale revision is refused; fresh revision re-confirms and clears score_changed.
      await expect(confirmStartingZones(tonight.eventId, [
        { ...confirmOf(afterCorrection.players[0], 1), revision: before.revision },
      ])).rejects.toMatchObject({ name: 'ConflictError' });

      const reconfirmed = await confirmStartingZones(tonight.eventId, [confirmOf(afterCorrection.players[0], 1)]);
      expect(reconfirmed.players[0]).toMatchObject({
        current_zone: 1,
        suggested_zone: 1,
        confirmed: true,
        score_changed: false,
      });
    }));

  it('works after registration is reopened', () => withRollback(db, async (tx) => {
    mockAuth.pg = tx;
    const { leagueId } = await seedLeague(tx);
    await enableHandicaps(tx, leagueId);
    const ids = await createPlayers(tx, [
      { name: 'Reopen 1' }, { name: 'Reopen 2' }, { name: 'Reopen 3' }, { name: 'Reopen 4' },
    ]);

    const tonight = await createNight(tx, leagueId, ids, { qualificationDistanceFt: 27, qualificationFrameCount: 2 });
    for (const entryId of tonight.eventPlayerIds) {
      await recordFrames(tx, tonight.eventId, entryId, [3, 3], 27);
    }
    const [before] = (await getStartingZoneSuggestions(tonight.eventId)).players;

    await startBracketPlay(tonight.eventId);
    await expect(confirmStartingZones(tonight.eventId, [confirmOf(before, 3)])).rejects.toMatchObject({ name: 'ConflictError' });

    await reopenRegistrationDb(tx, tonight.eventId, { keepTeams: false, discardScores: true });
    const reopened = await confirmStartingZones(tonight.eventId, [confirmOf(before, 3)]);
    expect(reopened.players.find((p) => p.event_player_id === before.event_player_id)).toMatchObject({
      current_zone: 3,
      confirmed: true,
      score_changed: false,
    });
    expect(await openPeriodOf(tx, leagueId, before.player_id)).toMatchObject({ zone: 3 });
  }));

  it('is all-or-nothing on batch conflicts and validates unknown zones, membership and completion', () =>
    withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const { leagueId } = await seedLeague(tx);
      await enableHandicaps(tx, leagueId);
      const [okId, staleId, incompleteId, otherId] = await createPlayers(tx, [
        { name: 'A Ok' }, { name: 'B Stale' }, { name: 'C Incomplete' }, { name: 'D Other' },
      ]);

      const tonight = await createNight(tx, leagueId, [okId, staleId, incompleteId], {
        qualificationDistanceFt: 27,
        qualificationFrameCount: 2,
      });
      const otherNight = await createNight(tx, leagueId, [otherId], {
        qualificationDistanceFt: 27,
        qualificationFrameCount: 2,
      });
      await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[0], [3, 3], 27);
      await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[1], [3, 3], 27);
      await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[2], [3], 27);
      await recordFrames(tx, otherNight.eventId, otherNight.eventPlayerIds[0], [3, 3], 27);

      const list = (await getStartingZoneSuggestions(tonight.eventId)).players;
      const ok = list.find((p) => p.player_id === okId)!;
      const stale = list.find((p) => p.player_id === staleId)!;
      const incomplete = list.find((p) => p.player_id === incompleteId)!;
      const [other] = (await getStartingZoneSuggestions(otherNight.eventId)).players;

      // Batch with one stale revision rolls back the valid player too.
      await expect(confirmStartingZones(tonight.eventId, [
        confirmOf(ok, 3),
        { ...confirmOf(stale, 3), revision: 'stale-revision' },
      ])).rejects.toMatchObject({ name: 'ConflictError' });
      expect(await openPeriodOf(tx, leagueId, okId)).toMatchObject({ zone: 2, started_by_user: null });
      expect((await entryRowOf(tx, ok.event_player_id)).starting_zone_revision).toBeNull();

      // Unknown zone -> 400 BadRequestError.
      await expect(confirmStartingZones(tonight.eventId, [confirmOf(ok, 4)])).rejects.toMatchObject({ name: 'BadRequestError' });

      // Entry from another event -> 409 ConflictError.
      await expect(confirmStartingZones(tonight.eventId, [confirmOf(other, 3)])).rejects.toMatchObject({ name: 'ConflictError' });

      // Incomplete player -> 409 ConflictError.
      await expect(confirmStartingZones(tonight.eventId, [confirmOf(incomplete, 3)])).rejects.toMatchObject({ name: 'ConflictError' });
    }));

  it('prevents two organizers from silently overwriting each other (stale zone or stale confirmed flag)', () =>
    withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const { leagueId } = await seedLeague(tx);
      await enableHandicaps(tx, leagueId);
      const [samId, patId] = await createPlayers(tx, [{ name: 'Sam' }, { name: 'Pat' }]);

      const tonight = await createNight(tx, leagueId, [samId, patId], {
        qualificationDistanceFt: 27,
        qualificationFrameCount: 2,
      });
      await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[0], [3, 3], 27);
      await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[1], [2, 2], 27);

      // Both admins read the same initial GET view (both players unconfirmed in Zone 2).
      const staleView = (await getStartingZoneSuggestions(tonight.eventId)).players;
      const samStale = staleView.find((p) => p.player_id === samId)!;
      const patStale = staleView.find((p) => p.player_id === patId)!;

      // Case 1: Admin A confirms Sam in Zone 3; Admin B's stale card (Zone 2, unconfirmed) tries Zone 2 -> 409.
      const afterSam = await confirmStartingZones(tonight.eventId, [confirmOf(samStale, 3)]);
      await expect(confirmStartingZones(tonight.eventId, [confirmOf(samStale, 2)])).rejects.toMatchObject({
        name: 'ConflictError',
        message: `${samStale.player_name}’s starting zone was already updated. No zones were saved. Check the list again.`,
      });
      expect(await openPeriodOf(tx, leagueId, samId)).toMatchObject({ zone: 3 });

      // Also stale zone when both already saw confirmed=true: Admin A moves Sam 3 -> 1, Admin B tries 3 -> 2 -> 409.
      const samConfirmed = afterSam.players.find((p) => p.player_id === samId)!;
      await confirmStartingZones(tonight.eventId, [confirmOf(samConfirmed, 1)]);
      await expect(confirmStartingZones(tonight.eventId, [confirmOf(samConfirmed, 2)])).rejects.toMatchObject({
        name: 'ConflictError',
      });
      expect(await openPeriodOf(tx, leagueId, samId)).toMatchObject({ zone: 1 });

      // Case 2: Stale confirmed flag with the same zone: Admin A confirms Pat in Zone 2; Admin B tries Zone 3
      // with expected_zone=2, expected_confirmed=false -> 409, Pat stays in Zone 2.
      await confirmStartingZones(tonight.eventId, [confirmOf(patStale, 2)]);
      await expect(confirmStartingZones(tonight.eventId, [confirmOf(patStale, 3)])).rejects.toMatchObject({
        name: 'ConflictError',
      });
      expect(await openPeriodOf(tx, leagueId, patId)).toMatchObject({ zone: 2 });
    }));

  it('rejects a repeated identical POST after a lost response with 409', () =>
    withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const { leagueId } = await seedLeague(tx);
      await enableHandicaps(tx, leagueId);
      const [movedId, keptId] = await createPlayers(tx, [{ name: 'LostMove' }, { name: 'LostSame' }]);

      const tonight = await createNight(tx, leagueId, [movedId, keptId], {
        qualificationDistanceFt: 27,
        qualificationFrameCount: 2,
      });
      await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[0], [3, 3], 27);
      await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[1], [2, 2], 27);

      const list = (await getStartingZoneSuggestions(tonight.eventId)).players;
      const movePayload = [confirmOf(list.find((p) => p.player_id === movedId)!, 3)];
      const samePayload = [confirmOf(list.find((p) => p.player_id === keptId)!, 2)];

      await confirmStartingZones(tonight.eventId, movePayload);
      await expect(confirmStartingZones(tonight.eventId, movePayload)).rejects.toMatchObject({ name: 'ConflictError' });

      await confirmStartingZones(tonight.eventId, samePayload);
      await expect(confirmStartingZones(tonight.eventId, samePayload)).rejects.toMatchObject({ name: 'ConflictError' });
    }));

  it('refuses confirming an unpaid entry with ConflictError and writes nothing', () =>
    withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const { leagueId } = await seedLeague(tx);
      await enableHandicaps(tx, leagueId);
      const [playerId] = await createPlayers(tx, [{ name: 'UnpaidConfirm' }]);

      const tonight = await createNight(tx, leagueId, [playerId], {
        qualificationDistanceFt: 27,
        qualificationFrameCount: 2,
      });
      await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[0], [3, 3], 27);
      const [candidate] = (await getStartingZoneSuggestions(tonight.eventId)).players;

      await tx.update(event_players).set({ payment_type: null }).where(eq(event_players.id, candidate.event_player_id));

      await expect(confirmStartingZones(tonight.eventId, [confirmOf(candidate, 3)])).rejects.toMatchObject({
        name: 'ConflictError',
        message: `${candidate.player_name} is no longer marked as paid. No zones were saved. Check the list again.`,
      });
      expect(await openPeriodOf(tx, leagueId, playerId)).toMatchObject({ zone: 2, started_by_user: null });
      expect(await entryRowOf(tx, candidate.event_player_id)).toMatchObject({
        zone: 2,
        starting_zone_revision: null,
      });
    }));

  it('refuses confirming a substituted-out entry with ConflictError and writes nothing', () =>
    withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const { leagueId } = await seedLeague(tx);
      await enableHandicaps(tx, leagueId);
      const [subOutId, subInId] = await createPlayers(tx, [{ name: 'SubOutConfirm' }, { name: 'SubInConfirm' }]);

      const tonight = await createNight(tx, leagueId, [subOutId, subInId], {
        qualificationDistanceFt: 27,
        qualificationFrameCount: 2,
      });
      await recordFrames(tx, tonight.eventId, tonight.eventPlayerIds[0], [3, 3], 27);
      const candidate = (await getStartingZoneSuggestions(tonight.eventId)).players
        .find((p) => p.player_id === subOutId)!;

      const [team] = await tx.insert(teams).values({ event_id: tonight.eventId }).returning();
      await tx.insert(team_member_substitutions).values({
        event_id: tonight.eventId,
        team_id: team.id,
        slot: 1,
        out_player_id: subOutId,
        out_event_player_id: tonight.eventPlayerIds[0],
        in_event_player_id: tonight.eventPlayerIds[1],
        reason: 'left_early',
        created_by: adminId,
      });

      await expect(confirmStartingZones(tonight.eventId, [confirmOf(candidate, 3)])).rejects.toMatchObject({ name: 'ConflictError' });
      expect(await openPeriodOf(tx, leagueId, subOutId)).toMatchObject({ zone: 2, started_by_user: null });
      expect(await entryRowOf(tx, candidate.event_player_id)).toMatchObject({
        zone: 2,
        starting_zone_revision: null,
      });
    }));

  it('restores a deletion copy made before event_players.starting_zone_revision existed', () =>
    withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const { leagueId } = await seedLeague(tx);
      await enableHandicaps(tx, leagueId);
      const [playerId] = await createPlayers(tx, [{ name: 'RestoreCopy' }]);
      const tonight = await createNight(tx, leagueId, [playerId], { qualificationDistanceFt: 27 });

      await deleteEventTx(tx, tonight.eventId, adminId);
      // The app's role can't edit a saved copy, so add one without the column, as an older app would have.
      const [copy] = await tx.execute<{ id: number }>(sql`insert into putting_league.deletion_copies
        (kind, target_id, deleted_by, label, rows)
        select kind, target_id, deleted_by, label, rows #- '{event_players,0,starting_zone_revision}'
        from putting_league.deletion_copies where target_id = ${tonight.eventId}
        returning id`);

      const { report } = await restoreCopyTx(tx, copy.id);
      expect(report).toContain('event_players.starting_zone_revision is newer than this copy, restoring as NULL');
      expect(await entryRowOf(tx, tonight.eventPlayerIds[0])).toMatchObject({
        starting_zone_revision: null,
      });
    }));
});

describe('confirmStartingZones concurrency (both commit orders)', () => {
  async function withCommittedNight(
    playerCount: number,
    fn: (seeded: SeededEvent) => Promise<void>
  ) {
    const { leagueId } = await seedLeague(db);
    await enableHandicaps(db, leagueId);
    const ids = await createPlayers(
      db,
      Array.from({ length: playerCount }, (_, i) => ({ name: `Race P${i + 1}` }))
    );
    const night = await createNight(db, leagueId, ids, {
      qualificationDistanceFt: 27,
      qualificationFrameCount: 2,
    });
    try {
      await fn(night);
    } finally {
      await cleanupLeague(db, { leagueId, playerIds: ids });
    }
  }

  it('refuses confirmation when a late 0 frame commits first', () => withCommittedNight(1, async (night) => {
    const [entryId] = night.eventPlayerIds;
    const [playerId] = night.playerIds;
    await recordFrames(db, night.eventId, entryId, [3], 27);
    mockAuth.pg = db;
    const [before] = (await getStartingZoneSuggestions(night.eventId)).players;

    let confirming!: Promise<PromiseSettledResult<unknown>[]>;
    await db.transaction(async (tx) => {
      await recordQualificationScoresDb(tx, { id: night.eventId }, 2, [{ eventPlayerId: entryId, puttsMade: 0 }], 27);
      mockAuth.pg = db;
      confirming = Promise.allSettled([confirmStartingZones(night.eventId, [confirmOf(before, 3)])]);
      await waitForBlockedBy(tx);
    });

    expect(await confirming).toMatchObject([{ status: 'rejected', reason: { name: 'ConflictError' } }]);
    expect(await openPeriodOf(db, night.leagueId, playerId)).toMatchObject({ zone: 2, started_by_user: null });
    expect((await entryRowOf(db, entryId)).starting_zone_revision).toBeNull();
  }));

  it('makes a late 0 frame wait when confirmation commits first', () => withCommittedNight(2, async (night) => {
    const [p1Entry, p2Entry] = night.eventPlayerIds;
    await recordFrames(db, night.eventId, p1Entry, [3, 3], 27);
    await recordFrames(db, night.eventId, p2Entry, [3], 27);
    mockAuth.pg = db;
    const p1 = (await getStartingZoneSuggestions(night.eventId)).players.find((p) => p.event_player_id === p1Entry)!;

    let scoring!: Promise<PromiseSettledResult<unknown>[]>;
    await db.transaction(async (tx) => {
      mockAuth.pg = tx;
      await confirmStartingZones(night.eventId, [confirmOf(p1, 3)]);
      scoring = Promise.allSettled([
        recordQualificationScoresDb(db, { id: night.eventId }, 2, [{ eventPlayerId: p2Entry, puttsMade: 0 }], 27),
      ]);
      await waitForBlockedBy(tx);
    });

    expect(await scoring).toMatchObject([{ status: 'fulfilled' }]);
    mockAuth.pg = db;
    const list = (await getStartingZoneSuggestions(night.eventId)).players;
    expect(list.find((p) => p.event_player_id === p1Entry)).toMatchObject({ current_zone: 3, confirmed: true });
    expect(list.find((p) => p.event_player_id === p2Entry)).toMatchObject({
      frames_completed: 2,
      putts_made: 3,
      suggested_zone: 2,
    });
  }));

  it('refuses confirmation when an admin score correction commits first', () => withCommittedNight(1, async (night) => {
    const [entryId] = night.eventPlayerIds;
    const [playerId] = night.playerIds;
    await recordFrames(db, night.eventId, entryId, [3, 3], 27);
    mockAuth.pg = db;
    const [before] = (await getStartingZoneSuggestions(night.eventId)).players;

    let confirming!: Promise<PromiseSettledResult<unknown>[]>;
    await db.transaction(async (tx) => {
      mockAuth.pg = tx;
      await saveEntryQualification(night.eventId, entryId, [{ frameNumber: 2, puttsMade: 0, expectedPuttsMade: 3 }], 27);
      mockAuth.pg = db;
      confirming = Promise.allSettled([confirmStartingZones(night.eventId, [confirmOf(before, 3)])]);
      await waitForBlockedBy(tx);
    });

    expect(await confirming).toMatchObject([{ status: 'rejected', reason: { name: 'ConflictError' } }]);
    expect(await openPeriodOf(db, night.leagueId, playerId)).toMatchObject({ zone: 2, started_by_user: null });
  }));

  it('makes a score correction wait when confirmation commits first, then keeps zone and reports score_changed', () =>
    withCommittedNight(1, async (night) => {
      const [entryId] = night.eventPlayerIds;
      await recordFrames(db, night.eventId, entryId, [3, 3], 27);
      mockAuth.pg = db;
      const [before] = (await getStartingZoneSuggestions(night.eventId)).players;

      let correcting!: Promise<PromiseSettledResult<unknown>[]>;
      await db.transaction(async (tx) => {
        mockAuth.pg = tx;
        await confirmStartingZones(night.eventId, [confirmOf(before, 3)]);
        mockAuth.pg = db;
        correcting = Promise.allSettled([
          saveEntryQualification(night.eventId, entryId, [{ frameNumber: 2, puttsMade: 0, expectedPuttsMade: 3 }], 27),
        ]);
        await waitForBlockedBy(tx);
      });

      expect(await correcting).toMatchObject([{ status: 'fulfilled' }]);
      mockAuth.pg = db;
      const [after] = (await getStartingZoneSuggestions(night.eventId)).players;
      expect(after).toMatchObject({
        current_zone: 3,
        suggested_zone: 2,
        confirmed: true,
        score_changed: true,
      });
    }));

  it('refuses confirmation when payment is removed first', () => withCommittedNight(1, async (night) => {
    const [entryId] = night.eventPlayerIds;
    const [playerId] = night.playerIds;
    await recordFrames(db, night.eventId, entryId, [3, 3], 27);
    mockAuth.pg = db;
    const [before] = (await getStartingZoneSuggestions(night.eventId)).players;

    let confirming!: Promise<PromiseSettledResult<unknown>[]>;
    await db.transaction(async (tx) => {
      await updateEventPlayerPayment(tx, night.eventId, playerId, null);
      confirming = Promise.allSettled([confirmStartingZones(night.eventId, [confirmOf(before, 3)])]);
      await waitForBlockedBy(tx);
    });

    expect(await confirming).toMatchObject([{ status: 'rejected', reason: { name: 'ConflictError' } }]);
    expect(await openPeriodOf(db, night.leagueId, playerId)).toMatchObject({ zone: 2, started_by_user: null });
    expect((await entryRowOf(db, entryId)).starting_zone_revision).toBeNull();
  }));

  it('makes payment removal wait when confirmation commits first, leaving the zone confirmed', () =>
    withCommittedNight(1, async (night) => {
      const [entryId] = night.eventPlayerIds;
      const [playerId] = night.playerIds;
      await recordFrames(db, night.eventId, entryId, [3, 3], 27);
      mockAuth.pg = db;
      const [before] = (await getStartingZoneSuggestions(night.eventId)).players;

      let unpaying!: Promise<PromiseSettledResult<unknown>[]>;
      await db.transaction(async (tx) => {
        mockAuth.pg = tx;
        await confirmStartingZones(night.eventId, [confirmOf(before, 3)]);
        unpaying = Promise.allSettled([updateEventPlayerPayment(db, night.eventId, playerId, null)]);
        await waitForBlockedBy(tx);
      });

      expect(await unpaying).toMatchObject([{ status: 'fulfilled', value: { payment_type: null } }]);
      expect(await openPeriodOf(db, night.leagueId, playerId)).toMatchObject({ zone: 3, started_by_user: adminId });
      expect(await entryRowOf(db, entryId)).toMatchObject({
        zone: 3,
        payment_type: null,
        starting_zone_revision: before.revision,
      });
    }));

  it('refuses confirmation when bracket start commits first', () => withCommittedNight(4, async (night) => {
    for (const id of night.eventPlayerIds) await recordFrames(db, night.eventId, id, [3, 3], 27);
    mockAuth.pg = db;
    const [before] = (await getStartingZoneSuggestions(night.eventId)).players;

    let confirming!: Promise<PromiseSettledResult<unknown>[]>;
    await db.transaction(async (tx) => {
      mockAuth.pg = tx;
      await startBracketPlay(night.eventId);
      mockAuth.pg = db;
      confirming = Promise.allSettled([confirmStartingZones(night.eventId, [confirmOf(before, 3)])]);
      await waitForBlockedBy(tx);
    });

    expect(await confirming).toMatchObject([{ status: 'rejected', reason: { name: 'ConflictError' } }]);
    expect(await openPeriodOf(db, night.leagueId, before.player_id)).toMatchObject({ zone: 2, started_by_user: null });
  }));

  it('makes bracket start wait when confirmation commits first, carrying the confirmed zone into the bracket', () =>
    withCommittedNight(4, async (night) => {
      for (const id of night.eventPlayerIds) await recordFrames(db, night.eventId, id, [3, 3], 27);
      mockAuth.pg = db;
      const [before] = (await getStartingZoneSuggestions(night.eventId)).players;

      let starting!: Promise<PromiseSettledResult<unknown>[]>;
      await db.transaction(async (tx) => {
        mockAuth.pg = tx;
        await confirmStartingZones(night.eventId, [confirmOf(before, 3)]);
        mockAuth.pg = db;
        starting = Promise.allSettled([startBracketPlay(night.eventId)]);
        await waitForBlockedBy(tx);
      });

      expect(await starting).toMatchObject([{ status: 'fulfilled', value: { status: 'bracket' } }]);
      expect(await entryRowOf(db, before.event_player_id)).toMatchObject({ zone: 3, putt_distance_ft: '33.00' });
    }));

  it('makes seedPlayerZones wait and skip as putted when confirmation commits first', () =>
    withCommittedNight(1, async (night) => {
      const [entryId] = night.eventPlayerIds;
      const [playerId] = night.playerIds;
      await recordFrames(db, night.eventId, entryId, [3, 3], 27);
      mockAuth.pg = db;
      const [before] = (await getStartingZoneSuggestions(night.eventId)).players;

      let seeding!: Promise<PromiseSettledResult<unknown>[]>;
      await db.transaction(async (tx) => {
        mockAuth.pg = tx;
        await confirmStartingZones(night.eventId, [confirmOf(before, 3)]);
        mockAuth.pg = db;
        seeding = Promise.allSettled([
          seedPlayerZones(night.leagueId, [{ player_id: playerId, zone: 1 }], 'Late seed'),
        ]);
        await waitForBlockedBy(tx);
      });

      expect(await seeding).toMatchObject([
        { status: 'fulfilled', value: { applied: 0, unchanged: 0, skipped: [{ player_id: playerId, reason: 'putted' }] } },
      ]);
      expect(await openPeriodOf(db, night.leagueId, playerId)).toMatchObject({ zone: 3, note: '6 of 6 from 27 ft' });
    }));

  it('serializes when seedPlayerZones commits first and refuses confirming a player seeded before qualifying', () =>
    withCommittedNight(2, async (night) => {
      const [seededEntry, freshEntry] = night.eventPlayerIds;
      const [seededPlayer, freshPlayer] = night.playerIds;
      await recordFrames(db, night.eventId, freshEntry, [3, 3], 27);
      mockAuth.pg = db;
      const fresh = (await getStartingZoneSuggestions(night.eventId)).players
        .find((p) => p.event_player_id === freshEntry)!;

      // Seed seededPlayer to Zone 3 (differs from default Zone 2 so started_by_user is set) while
      // confirmStartingZones for freshPlayer waits on the shared league event locks.
      let confirming!: Promise<PromiseSettledResult<unknown>[]>;
      await db.transaction(async (tx) => {
        mockAuth.pg = tx;
        const seeded = await seedPlayerZones(night.leagueId, [{ player_id: seededPlayer, zone: 3 }], 'Seeded first');
        expect(seeded).toEqual({ applied: 1, unchanged: 0, skipped: [] });
        mockAuth.pg = db;
        confirming = Promise.allSettled([confirmStartingZones(night.eventId, [confirmOf(fresh, 3)])]);
        await waitForBlockedBy(tx);
      });

      expect(await confirming).toMatchObject([{ status: 'fulfilled' }]);
      expect(await openPeriodOf(db, night.leagueId, freshPlayer)).toMatchObject({ zone: 3 });

      // Now seededPlayer qualifies; confirmation must be refused because their zone was organizer-chosen.
      await recordFrames(db, night.eventId, seededEntry, [1, 1], 27);
      mockAuth.pg = db;
      const listed = (await getStartingZoneSuggestions(night.eventId)).players;
      expect(listed.map((p) => p.player_id)).toEqual([freshPlayer]);

      const frames = await db.select().from(qualification_frames).where(eq(qualification_frames.event_player_id, seededEntry));
      const { startingZoneRevision } = await import('@/lib/services/handicap/decision');
      await expect(confirmStartingZones(night.eventId, [{
        event_player_id: seededEntry,
        zone: 1,
        revision: startingZoneRevision(frames),
        expected_zone: 3,
        expected_confirmed: false,
      }])).rejects.toMatchObject({ name: 'ConflictError' });
      expect(await openPeriodOf(db, night.leagueId, seededPlayer)).toMatchObject({ zone: 3, note: 'Seeded first' });
    }));
});
