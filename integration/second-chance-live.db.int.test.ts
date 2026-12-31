/**
 * Second chance during the main event's bracket: entry by elimination, syncing later
 * knockouts in, the one-per-event rule, and what a match reset in the main event does.
 */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { event_placements, event_players, events, players, team_member_substitutions } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import { addPlayerToEvent } from '@/lib/services/event-player';
import { resetMatchResult } from '@/lib/services/bracket/bracket-service';
import { withTransaction } from '@/lib/db/tx';
import { createSecondChanceEvent, updateEventSettingsTx } from '@/lib/services/event/event-service';
import {
  eligibleSecondChancePlayerIds,
  getSecondChanceAdminSignup,
  getSecondChanceRoster,
  getSecondChanceSummary,
  getSecondChanceSignup,
  setSecondChanceDecline,
  syncSecondChancePlayers,
} from '@/lib/services/event/second-chance';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { playMatch, playOutBracket, playableMatches } from './db/play';
import { cleanupLeague, getBracketSnapshot, getParticipantPlayers, seedBracket, type SeededEvent } from './db/seed';

const mockAuth: { pg?: Executor } = {};
jest.mock('@/lib/services/auth', () => ({
  authorizeEventAdmin: async () => ({ user: { id: 'integration-user' }, event: {}, pg: mockAuth.pg }),
  authorizeLeagueAdmin: async () => ({ user: { id: 'integration-user' }, pg: mockAuth.pg }),
  authorizeEventView: async (eventId: string) => ({
    user: { id: 'integration-user' },
    event: { id: eventId },
    isAdmin: true,
    pg: mockAuth.pg,
  }),
}));

const db = createTestDb(10);
const committed: SeededEvent[] = [];
afterAll(async () => {
  for (const event of committed) await cleanupLeague(db, event);
  await closeDb(db);
});

const accessCode = () => `sc${randomUUID().replace(/-/g, '').slice(0, 12)}`;
const opponent1Wins = () => 'opponent1' as const;

/** Play every playable match in `groupNumber` (and only those) until none is left. */
async function playGroup(tx: Executor, eventId: string, groupNumber: number): Promise<void> {
  for (;;) {
    const next = playableMatches(await getBracketSnapshot(tx, eventId)).filter((match) => match.group_number === groupNumber);
    if (next.length === 0) return;
    await playMatch(tx, eventId, next[0].id, opponent1Wins());
  }
}

async function loserPlayerIds(tx: Executor, eventId: string, groupNumber: number): Promise<string[]> {
  const snapshot = await getBracketSnapshot(tx, eventId);
  const playerIds: string[] = [];
  for (const match of snapshot.matches.filter((candidate) => candidate.group_number === groupNumber)) {
    const loser = [match.opponent1, match.opponent2]
      .map((opponent) => opponent as { id?: number; result?: string } | null)
      .find((opponent) => opponent?.result === 'loss');
    if (loser?.id == null) continue;
    const eventPlayerIds = await getParticipantPlayers(tx, eventId, loser.id);
    const rows = await tx.select({ player_id: event_players.player_id, id: event_players.id }).from(event_players)
      .where(eq(event_players.event_id, eventId));
    playerIds.push(...rows.filter((row) => eventPlayerIds.includes(row.id)).map((row) => row.player_id));
  }
  return playerIds.sort();
}

async function entrantIds(tx: Executor, eventId: string): Promise<string[]> {
  const rows = await tx.select({ player_id: event_players.player_id }).from(event_players)
    .where(eq(event_players.event_id, eventId));
  return rows.map((row) => row.player_id).sort();
}

describe('second chance during bracket play', () => {
  it('publishes the signup only while the second chance is open', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const { eventId } = await seedBracket(tx, { teams: 4 });
      expect(await getSecondChanceSignup(eventId)).toBeNull();
      expect(await getSecondChanceAdminSignup(eventId)).toBeNull();
      const child = await createSecondChanceEvent(eventId, { access_code: accessCode() });
      const empty = { pending: [], signed_up: [], knocked_out: 0, other_signups: 0, entry_fee: null };
      expect(await getSecondChanceSignup(eventId)).toEqual(empty);
      for (const status of ['bracket', 'completed'] as const) {
        await tx.update(events).set({ status }).where(eq(events.id, child.id));
        expect(await getSecondChanceSignup(eventId)).toBeNull();
        expect(await getSecondChanceAdminSignup(eventId)).toBeNull();
        expect(await getSecondChanceSignup(child.id)).toBeNull();
      }
      await tx.update(events).set({ status: 'pre-bracket', entry_fee_per_player: '7.50' }).where(eq(events.id, child.id));
      expect(await getSecondChanceSignup(eventId)).toEqual({ ...empty, entry_fee: 7.5 });
    });
  });

  it('omits substituted entries but names a fresh signup by the same player', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const { eventId } = await seedBracket(tx, { teams: 4, bracketFormat: 'single_elimination' });
      const child = await createSecondChanceEvent(eventId, { access_code: accessCode() });
      const [semi] = playableMatches(await getBracketSnapshot(tx, eventId));
      await playMatch(tx, eventId, semi.id, 'opponent1');
      const [out, other] = (await getSecondChanceRoster(child.id)).pending;
      await syncSecondChancePlayers(child.id, out.player_id);
      await tx.update(events).set({ status: 'pre-bracket' }).where(eq(events.id, child.id));
      const [entry] = await tx.select().from(event_players).where(eq(event_players.event_id, child.id));
      await tx.insert(team_member_substitutions).values({
        event_id: child.id, slot: 1, out_player_id: out.player_id, out_event_player_id: entry.id, reason: 'left_early',
      });
      const summary = { pending: [other.full_name], signed_up: [], knocked_out: 2, other_signups: 0, entry_fee: null };
      expect(await getSecondChanceSignup(eventId)).toEqual(summary);
      await tx.delete(event_players).where(eq(event_players.id, entry.id));
      await addPlayerToEvent(child.id, out.player_id);
      expect(await getSecondChanceSignup(eventId)).toEqual({ ...summary, signed_up: [out.full_name] });
    });
  });

  it('starts empty while nobody is out, as single elimination', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const parent = await seedBracket(tx, { teams: 4 });

      expect(await getSecondChanceSummary(parent.eventId)).toMatchObject({
        status: 'bracket', eliminated_count: 0, child: null, can_create: true,
      });
      const child = await createSecondChanceEvent(parent.eventId, { access_code: accessCode() });
      expect(child).toMatchObject({
        status: 'created',
        team_size: 1,
        bracket_format: 'single_elimination',
        double_grand_final: false,
        third_place_match: false,
      });
      expect(await entrantIds(tx, child.id)).toEqual([]);
      expect(await getSecondChanceSummary(parent.eventId)).toMatchObject({
        child: { id: child.id, status: 'created' }, can_create: false,
      });
    });
  });

  it('offers everyone but the winners after Complete anyway, an unbeaten runner-up included', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const parent = await seedBracket(tx, { teams: 4, laneCount: 2 });
      const [first] = playableMatches(await getBracketSnapshot(tx, parent.eventId));
      await playMatch(tx, parent.eventId, first.id, opponent1Wins());
      await updateEventSettingsTx(tx, parent.eventId, { status: 'completed', force: true });

      const placements = await tx.select().from(event_placements).where(eq(event_placements.event_id, parent.eventId));
      const { participants, matches } = await getBracketSnapshot(tx, parent.eventId);
      const playersOf = async (place: number) => {
        const teamId = placements.find((row) => row.placement === place)?.team_id;
        const participant = participants.find((row) => row.team_id === teamId)!;
        const lost = matches.some((match) => [match.opponent1, match.opponent2]
          .some((slot) => (slot as { id?: number; result?: string } | null)?.id === participant.id
            && (slot as { result?: string }).result === 'loss'));
        const entries = await getParticipantPlayers(tx, parent.eventId, participant.id);
        const rows = await tx.select({ id: event_players.id, player_id: event_players.player_id }).from(event_players)
          .where(eq(event_players.event_id, parent.eventId));
        return { lost, playerIds: rows.filter((row) => entries.includes(row.id)).map((row) => row.player_id) };
      };
      const winner = await playersOf(1);
      const runnerUp = await playersOf(2);
      expect(runnerUp.lost).toBe(false);

      const eligible = await eligibleSecondChancePlayerIds(tx, { id: parent.eventId, status: 'completed' });
      expect(eligible).toHaveLength(6);
      expect(eligible).toEqual(expect.arrayContaining(runnerUp.playerIds));
      expect(eligible.filter((id) => winner.playerIds.includes(id))).toEqual([]);
    });
  });

  it('offers the loser of a two-team double elimination before and after completion', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const parent = await seedBracket(tx, { teams: 2 });
      const eligible = async (status: 'bracket' | 'completed') =>
        (await eligibleSecondChancePlayerIds(tx, { id: parent.eventId, status })).sort();
      expect(await eligible('bracket')).toEqual([]);

      await playGroup(tx, parent.eventId, 1);
      const losers = await loserPlayerIds(tx, parent.eventId, 1);
      expect(losers).toHaveLength(2);
      expect(await eligible('bracket')).toEqual(losers);

      await updateEventSettingsTx(tx, parent.eventId, { status: 'completed' });
      expect(await eligible('completed')).toEqual(losers);
    });
  });

  it('offers losers-bracket losers only: a winners-bracket loss is not elimination', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const parent = await seedBracket(tx, { teams: 4, laneCount: 2 });
      await playGroup(tx, parent.eventId, 1);
      expect((await getSecondChanceSummary(parent.eventId)).eliminated_count).toBe(0);

      await playGroup(tx, parent.eventId, 2);
      const knockedOut = await loserPlayerIds(tx, parent.eventId, 2);
      expect(knockedOut.length).toBeGreaterThan(0);
      expect((await getSecondChanceSummary(parent.eventId)).eliminated_count).toBe(knockedOut.length);

      const child = await createSecondChanceEvent(parent.eventId, { access_code: accessCode(), bracket_format: 'double_elimination' });
      expect(child.bracket_format).toBe('double_elimination');
      expect(child.double_grand_final).toBe(true);
      expect(await entrantIds(tx, child.id)).toEqual([]);
      expect((await getSecondChanceRoster(child.id)).pending.map((player) => player.player_id).sort()).toEqual(knockedOut);
    });
  });

  it('hides declines from public signup and bulk sync, but explicit entry takes precedence', async () => {
    await withRollback(db, async tx => {
      mockAuth.pg = tx;
      const { eventId } = await seedBracket(tx, { teams: 4, bracketFormat: 'single_elimination' });
      const child = await createSecondChanceEvent(eventId, { access_code: accessCode() });
      const [semi] = playableMatches(await getBracketSnapshot(tx, eventId));
      await playMatch(tx, eventId, semi.id, 'opponent1');
      const [first, other] = (await getSecondChanceRoster(child.id)).pending;
      const mark = (declined: boolean) => setSecondChanceDecline(child.id, first.player_id, declined);
      const removed = await mark(true);
      expect(removed).toMatchObject({ pending: [other], declined: [first] });
      expect(await mark(true)).toEqual(removed);
      expect(await getSecondChanceRoster(child.id)).toEqual(removed);
      expect(await getSecondChanceSignup(eventId)).toEqual({
        pending: [other.full_name], signed_up: [], knocked_out: 2, other_signups: 0, entry_fee: null,
      });
      const restored = await mark(false);
      expect(restored).toMatchObject({ pending: [first, other], declined: [] });
      expect(await mark(false)).toEqual(restored);
      const signup = await getSecondChanceSignup(eventId);
      expect(signup?.pending).toEqual([first.full_name, other.full_name]);
      expect(await getSecondChanceAdminSignup(eventId)).toEqual({
        ...signup, second_chance_id: child.id, pending_players: [first, other],
      });

      await tx.update(events).set({ status: 'pre-bracket' }).where(eq(events.id, child.id));
      await mark(true);
      expect(await syncSecondChancePlayers(child.id)).toMatchObject({ added: 1, declined: [first] });
      expect(await entrantIds(tx, child.id)).toEqual([other.player_id]);
      expect(await syncSecondChancePlayers(child.id, first.player_id)).toMatchObject({ added: 1, declined: [] });
      await expect(mark(true)).rejects.toMatchObject({ name: 'BadRequestError' });
      await tx.delete(event_players).where(eq(event_players.event_id, child.id));
      expect((await getSecondChanceRoster(child.id)).declined).toEqual([first]);
      await addPlayerToEvent(child.id, first.player_id);
      expect((await getSecondChanceRoster(child.id)).declined).toEqual([]);
      expect((await getSecondChanceSignup(eventId))?.signed_up).toEqual([first.full_name]);
    });
  });

  it('allows undo after a knockout reset and restricts writes to open second chances', async () => {
    await withRollback(db, async tx => {
      mockAuth.pg = tx;
      const { eventId } = await seedBracket(tx, { teams: 4, bracketFormat: 'single_elimination' });
      const child = await createSecondChanceEvent(eventId, { access_code: accessCode() });
      const [semi] = playableMatches(await getBracketSnapshot(tx, eventId));
      await playMatch(tx, eventId, semi.id, 'opponent1');
      const [player] = (await getSecondChanceRoster(child.id)).pending;
      const mark = (declined: boolean) => setSecondChanceDecline(child.id, player.player_id, declined);
      const badRequest = { name: 'BadRequestError' };
      await expect(setSecondChanceDecline(eventId, player.player_id, true)).rejects.toMatchObject(badRequest);
      await mark(true);
      await resetMatchResult(eventId, semi.id);
      await expect(mark(true)).rejects.toMatchObject(badRequest);
      expect(await mark(false)).toMatchObject({ pending: [], declined: [] });
      await playMatch(tx, eventId, semi.id, 'opponent1');
      expect((await getSecondChanceRoster(child.id)).pending).toContainEqual(player);
      for (const status of ['bracket', 'completed'] as const) {
        await tx.update(events).set({ status }).where(eq(events.id, child.id));
        await expect(mark(true)).rejects.toMatchObject(badRequest);
        await expect(mark(false)).rejects.toMatchObject(badRequest);
      }
    });
  });

  it('adds later knockouts on sync, and only before the second-chance bracket starts', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const parent = await seedBracket(tx, { teams: 8, laneCount: 4, bracketFormat: 'single_elimination' });
      const child = await createSecondChanceEvent(parent.eventId, { access_code: accessCode() });

      // Quarterfinals: four players' teams (doubles) are out.
      const firstRound = playableMatches(await getBracketSnapshot(tx, parent.eventId)).filter((m) => m.round_number === 1);
      for (const match of firstRound) await playMatch(tx, parent.eventId, match.id, 'opponent1');

      const before = await getSecondChanceRoster(child.id);
      expect(before.pending).toHaveLength(8);
      expect(before.can_sync).toBe(true);

      const synced = await syncSecondChancePlayers(child.id);
      expect(synced.added).toBe(8);
      // Each knocked-out player made one putt per frame in the still-live parent.
      const seeded = await tx.select().from(event_players).where(eq(event_players.event_id, child.id));
      expect(seeded.map(row => [row.scoring_method, Number(row.pfa_score)]))
        .toEqual(Array(8).fill(['pfa', 1]));
      expect(synced.pending).toEqual([]);
      expect(await entrantIds(tx, child.id)).toEqual(await loserPlayerIds(tx, parent.eventId, 1));

      // Idempotent: nothing new to add.
      expect((await syncSecondChancePlayers(child.id)).added).toBe(0);

      await tx.update(events).set({ status: 'bracket' }).where(eq(events.id, child.id));
      await expect(syncSecondChancePlayers(child.id)).rejects.toMatchObject({ name: 'BadRequestError' });
      expect((await getSecondChanceRoster(child.id)).can_sync).toBe(false);
    });
  });

  it('skips a substituted-out player with no entry on reopen but allows deliberate registration', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const parent = await seedBracket(tx, { teams: 4, bracketFormat: 'single_elimination' });
      const [semi] = playableMatches(await getBracketSnapshot(tx, parent.eventId));
      await playMatch(tx, parent.eventId, semi.id, 'opponent1');
      const child = await createSecondChanceEvent(parent.eventId, { access_code: accessCode() });
      const [out, other] = (await getSecondChanceRoster(child.id)).pending;

      // After reopening, only the substitution history identifies the deleted entry.
      await tx.update(events).set({ status: 'pre-bracket' }).where(eq(events.id, child.id));
      await tx.insert(team_member_substitutions).values({
        event_id: child.id, slot: 1, out_player_id: out.player_id, reason: 'left_early',
      });
      expect((await getSecondChanceRoster(child.id)).pending).toEqual([other]);
      await expect(setSecondChanceDecline(child.id, out.player_id, true)).rejects.toMatchObject({ name: 'BadRequestError' });
      await expect(syncSecondChancePlayers(child.id, out.player_id)).rejects.toMatchObject({ name: 'BadRequestError' });
      expect((await syncSecondChancePlayers(child.id)).added).toBe(1);
      expect(await entrantIds(tx, child.id)).toEqual([other.player_id]);

      await addPlayerToEvent(child.id, out.player_id);
      expect(await entrantIds(tx, child.id)).toEqual([out.player_id, other.player_id].sort());
    });
  });

  it('adds one knocked-out player at a time, and only a pending one', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const parent = await seedBracket(tx, { teams: 4, bracketFormat: 'single_elimination' });
      const semi = playableMatches(await getBracketSnapshot(tx, parent.eventId))[0];
      await playMatch(tx, parent.eventId, semi.id, 'opponent1');
      const child = await createSecondChanceEvent(parent.eventId, { access_code: accessCode() });
      const [first, second] = (await getSecondChanceRoster(child.id)).pending;

      const synced = await syncSecondChancePlayers(child.id, first.player_id);
      expect(synced.added).toBe(1);
      expect(synced.pending).toEqual([second]);
      expect(await entrantIds(tx, child.id)).toEqual([first.player_id]);

      await expect(syncSecondChancePlayers(child.id, first.player_id))
        .rejects.toMatchObject({ name: 'BadRequestError', message: 'That player is already entered' });
      const alive = parent.playerIds.find((id) => id !== first.player_id && id !== second.player_id)!;
      await expect(syncSecondChancePlayers(child.id, alive))
        .rejects.toMatchObject({ name: 'BadRequestError', message: 'That player has not been knocked out of the main event' });
      expect(await entrantIds(tx, child.id)).toEqual([first.player_id]);
    });
  });

  it('flags, but never removes, an entrant whose knockout was reset in the main event', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const parent = await seedBracket(tx, { teams: 4, bracketFormat: 'single_elimination' });
      const semi = playableMatches(await getBracketSnapshot(tx, parent.eventId))[0];
      await playMatch(tx, parent.eventId, semi.id, 'opponent1');
      const child = await createSecondChanceEvent(parent.eventId, { access_code: accessCode() });
      await syncSecondChancePlayers(child.id);
      const entered = await entrantIds(tx, child.id);
      expect(entered).toHaveLength(2);

      await resetMatchResult(parent.eventId, semi.id);

      const roster = await getSecondChanceRoster(child.id);
      expect(roster.not_eliminated.map((player) => player.player_id).sort()).toEqual(entered);
      expect((await syncSecondChancePlayers(child.id)).added).toBe(0);
      expect(await entrantIds(tx, child.id)).toEqual(entered);
    });
  });

  it('does not flag an entrant who never played in the main event', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const parent = await seedBracket(tx, { teams: 4 });
      const child = await createSecondChanceEvent(parent.eventId, { access_code: accessCode() });
      const [walkIn] = await tx.insert(players).values({ full_name: `Walk-in ${randomUUID()}` }).returning({ id: players.id });
      await tx.insert(event_players).values({ event_id: child.id, player_id: walkIn.id, putt_distance_ft: '25' });

      expect((await getSecondChanceRoster(child.id)).not_eliminated).toEqual([]);
      expect(await getSecondChanceSignup(parent.eventId)).toEqual({
        pending: [], signed_up: [], knocked_out: 0, other_signups: 1, entry_fee: null,
      });
    });
  });

  it('offers everyone but the winners of a completed event', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const parent = await seedBracket(tx, { teams: 4, laneCount: 2, bracketFormat: 'single_elimination' });
      await playOutBracket(tx, parent.eventId, opponent1Wins);
      await withTransaction(tx, (inner) => updateEventSettingsTx(inner, parent.eventId, { status: 'completed' }));

      const child = await createSecondChanceEvent(parent.eventId, { access_code: accessCode() });
      expect(await entrantIds(tx, child.id)).toEqual([]);
      // Doubles, four teams: everyone but the winning pair.
      const names = (await getSecondChanceRoster(child.id)).pending.map(player => player.full_name);
      expect(names).toHaveLength(6);
      expect(await getSecondChanceSignup(parent.eventId)).toMatchObject({ pending: names, knocked_out: 6 });
      expect((await syncSecondChancePlayers(child.id)).added).toBe(6);
      expect(await getSecondChanceSignup(parent.eventId)).toMatchObject({ pending: [], signed_up: names, knocked_out: 6 });
      expect((await getSecondChanceRoster(child.id)).pending).toEqual([]);
      expect((await syncSecondChancePlayers(child.id)).added).toBe(0);
      expect((await getSecondChanceSummary(parent.eventId)).eliminated_count).toBe(6);
    });
  });

  it('refuses to sync an event that is not a second chance', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const parent = await seedBracket(tx, { teams: 2 });
      await expect(syncSecondChancePlayers(parent.eventId)).rejects.toMatchObject({ name: 'BadRequestError' });
    });
  });

  it('allows one second chance per event, even for concurrent requests', async () => {
    mockAuth.pg = db;
    const parent = await seedBracket(db, { teams: 2 });
    committed.push(parent);
    const outcomes = await Promise.allSettled([
      createSecondChanceEvent(parent.eventId, { access_code: accessCode() }),
      createSecondChanceEvent(parent.eventId, { access_code: accessCode() }),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.find((outcome) => outcome.status === 'rejected')).toMatchObject({
      reason: { name: 'ConflictError' },
    });
    await expect(createSecondChanceEvent(parent.eventId, { access_code: accessCode() }))
      .rejects.toMatchObject({ name: 'ConflictError' });
  });
});
