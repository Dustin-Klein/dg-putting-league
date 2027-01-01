/**
 * Starting-zone suggestions (qualification-flow Stage C, Task 11) against real Postgres:
 * decision 7 ("no zone record"), decision 8 (suggestions from putts made, not points),
 * revision sensitivity to 0 frames, unpaid/substituted-out exclusions, and event gates.
 */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  event_players,
  event_zone_distances,
  events,
  league_handicap_settings,
  league_handicap_zones,
  players,
  qualification_frames,
  qualification_rounds,
  team_member_substitutions,
  teams,
} from '@/lib/db/schema';
import { withTransaction, type Executor } from '@/lib/db/tx';
import { startBracket, updateEventSettingsTx } from '@/lib/services/event/event-service';
import { refreshEntrySnapshots } from '@/lib/services/handicap/snapshot';
import { getStartingZoneSuggestions } from '@/lib/services/handicap/starting-zones';
import { seedPlayerZones, setPlayerZone } from '@/lib/services/handicap/zone-service';
import { recordQualificationScoresDb } from '@/lib/services/qualification/qualification-service';
import { entryZoneStamp } from '@/lib/repositories/frame-repository.db';
import { DEFAULT_HANDICAP_SETTINGS, type HandicapSettings } from '@/lib/types/handicap';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { playOutBracket } from './db/play';
import { buildDeterministicPairings, seedLeague, type SeededEvent } from './db/seed';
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
