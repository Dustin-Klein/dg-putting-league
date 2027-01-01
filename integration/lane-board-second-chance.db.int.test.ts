/**
 * The lane board of a main event and its second chance: one board from either event,
 * holding only what is in bracket play.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import { bracket_match, bracket_stage, event_players, events, lanes, players } from '@/lib/db/schema';
import type { Tx } from '@/lib/db/tx';
import { getLanesForEvent } from '@/lib/repositories/lane-repository.db';
import { getPublicLaneBoard } from '@/lib/services/bracket/lane-board';
import { createSecondChanceEvent, startBracket } from '@/lib/services/event/event-service';
import { syncSecondChancePlayers } from '@/lib/services/event/second-chance';
import { lendLanes } from '@/lib/services/lane';
import type { LaneBoard } from '@/lib/types/lane-board';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { playMatch, playableMatches, scoreMatch } from './db/play';
import { getBracketSnapshot, seedBracket } from './db/seed';

// Setup acts as an admin; the board is read anonymously through the real authorizeEventView.
const mockDb: { tx?: Tx } = {};
jest.mock('@/lib/db/client', () => ({
  ...jest.requireActual('@/lib/db/client'),
  _getDb: () => mockDb.tx,
}));
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: null }, error: null }) } }),
}));
jest.mock('@/lib/services/auth', () => {
  const admin = async () => ({ user: { id: '00000000-0000-4000-8000-000000000001' }, event: {}, isAdmin: true, pg: mockDb.tx });
  return { ...jest.requireActual('@/lib/services/auth'), authorizeEventAdmin: admin, authorizeLeagueAdmin: admin };
});

const db = createTestDb();
afterAll(() => closeDb(db));

interface Pair {
  tx: Tx;
  mainId: string;
  childId: string;
}

/** 16 doubles teams with half of round 1 played, on 4 lanes, and a second chance not started yet. */
function withPair(fn: (pair: Pair) => Promise<void>) {
  return withRollback(db, async (tx) => {
    mockDb.tx = tx;
    const { eventId } = await seedBracket(tx, { teams: 16, laneCount: 4, bracketFormat: 'single_elimination' });
    const child = await createSecondChanceEvent(eventId, { access_code: `lb${randomUUID().replace(/-/g, '').slice(0, 12)}` });
    for (const match of playableMatches(await getBracketSnapshot(tx, eventId)).slice(0, 4)) {
      await playMatch(tx, eventId, match.id, 'opponent1');
    }
    await syncSecondChancePlayers(child.id);
    await fn({ tx, mainId: eventId, childId: child.id });
  });
}

async function startSecondChance({ tx, childId }: Pair): Promise<void> {
  await tx.update(event_players).set({ payment_type: 'cash' }).where(eq(event_players.event_id, childId));
  await setStatus(tx, childId, 'pre-bracket');
  const entrants = await tx
    .select({ id: event_players.id, player_id: event_players.player_id, name: players.full_name })
    .from(event_players)
    .innerJoin(players, eq(players.id, event_players.player_id))
    .where(eq(event_players.event_id, childId));
  await startBracket(
    tx,
    childId,
    undefined,
    entrants.map((entrant, i) => ({
      seed: i + 1, poolCombo: entrant.name, combinedScore: 100 - i, members: [{ eventPlayerId: entrant.id, slot: 1 }],
    })),
    entrants.map((entrant, i) => ({
      eventPlayerId: entrant.id,
      playerId: entrant.player_id,
      playerName: entrant.name,
      pfaScore: 100 - i,
      scoringMethod: 'default' as const,
      defaultPool: 'A' as const,
    }))
  );
}

async function setStatus(tx: Tx, eventId: string, status: 'created' | 'pre-bracket' | 'bracket' | 'completed') {
  await tx.update(events).set({ status }).where(eq(events.id, eventId));
}

/** Lend a lane with no match on it, taking one off if needed. */
async function lendOpenLane(tx: Tx, mainId: string): Promise<string> {
  const [lane] = await getLanesForEvent(tx, mainId);
  await tx.update(bracket_match).set({ lane_id: null }).where(eq(bracket_match.lane_id, lane.id));
  await tx.update(lanes).set({ status: 'idle' }).where(eq(lanes.id, lane.id));
  await lendLanes(mainId, [lane.id]);
  return lane.id;
}

const laneOf = (board: LaneBoard, laneId: string) => board.lanes.find((lane) => lane.id === laneId);
const onDeck = (board: LaneBoard) => board.on_deck.map((entry) => [entry.event, entry.position]);

describe('lane board of a main event and its second chance', () => {
  it('shortens names over both rosters, where one player in both is no clash', async () => {
    await withPair(async (pair) => {
      const { tx, mainId, childId } = pair;
      await startSecondChance(pair);
      const lent = await lendOpenLane(tx, mainId);
      const shortNames = async () =>
        laneOf(await getPublicLaneBoard(mainId), lent)!.match!.sides.map((side) => side.players[0].short_name);
      const [first, second] = laneOf(await getPublicLaneBoard(mainId), lent)!.match!.sides.map((side) => side.players[0].player_id);
      const rename = (id: string, full_name: string) => tx.update(players).set({ full_name }).where(eq(players.id, id));
      await rename(first, 'Chris Baker');
      await rename(second, 'Dana Uhlman');
      expect(await shortNames()).toEqual(['C. Baker', 'D. Uhlman']);

      const entrants = await tx.select({ id: event_players.player_id }).from(event_players).where(eq(event_players.event_id, childId));
      const mainOnly = await tx
        .select({ id: event_players.player_id })
        .from(event_players)
        .where(and(eq(event_players.event_id, mainId), notInArray(event_players.player_id, entrants.map(({ id }) => id))));
      await rename(mainOnly[0].id, 'Cody Baker');
      expect(await shortNames()).toEqual(['Chris Baker', 'D. Uhlman']);
    });
  });

  it('is the same board from either event, with a live second-chance match on the lent lane', async () => {
    await withPair(async (pair) => {
      const { tx, mainId, childId } = pair;
      await startSecondChance(pair);
      const lent = await lendOpenLane(tx, mainId);
      const [called] = await tx.select().from(bracket_match).where(eq(bracket_match.lane_id, lent));
      expect(called.event_id).toBe(childId);
      await scoreMatch(tx, childId, called.id, 'opponent1', 1);

      const fromMain = await getPublicLaneBoard(mainId);
      const fromChild = await getPublicLaneBoard(childId);

      expect(fromMain).toMatchObject({ event: 'main', event_status: 'bracket', partner_event_id: childId });
      expect(fromChild).toMatchObject({ event: 'second_chance', event_status: 'bracket', partner_event_id: mainId });
      expect(fromChild.lanes).toEqual(fromMain.lanes);
      expect(fromChild.on_deck).toEqual(fromMain.on_deck);

      expect(fromMain.lanes.map((lane) => lane.label)).toEqual(['Lane 1', 'Lane 2', 'Lane 3', 'Lane 4']);
      const lane = laneOf(fromMain, lent)!;
      expect(lane).toMatchObject({ lent: 'now', match: { id: called.id, event: 'second_chance', status: 'playing' } });
      expect(lane.match!.sides.map((side) => side.players.length)).toEqual([1, 1]);
      expect(Object.keys(lane.match!.frames[0].scores).sort()).toEqual(
        lane.match!.sides.flatMap((side) => side.players.map((player) => player.id)).sort()
      );
      const entries = await tx
        .select({ id: event_players.id, event_id: event_players.event_id, player_id: event_players.player_id })
        .from(event_players)
        .where(inArray(event_players.event_id, [mainId, childId]));
      const entryById = new Map(entries.map((entry) => [entry.id, entry]));
      for (const { match } of fromMain.lanes) {
        for (const player of match?.sides.flatMap((side) => side.players) ?? []) {
          expect(entryById.get(player.id)).toEqual({
            id: player.id, event_id: match!.event === 'main' ? mainId : childId, player_id: player.player_id,
          });
        }
      }
      const others = fromMain.lanes.filter((l) => l.id !== lent);
      expect(others.map((l) => [l.lent, l.match?.event])).toEqual(Array(3).fill([null, 'main']));

      // One entry each while both play.
      expect(onDeck(fromMain)).toEqual([['main', 1], ['second_chance', 1]]);
      expect(fromMain.on_deck.map((entry) => entry.teams.map((team) => team.length))).toEqual([[2, 2], [1, 1]]);
      expect(JSON.stringify(fromMain)).not.toMatch(/email|payment_type|access_code/);
    });
  });

  it('keeps the main match on a lane lent after it, then shows the second-chance match', async () => {
    await withPair(async (pair) => {
      const { tx, mainId, childId } = pair;
      await startSecondChance(pair);
      const busy = (await getPublicLaneBoard(mainId)).lanes.find((lane) => lane.match)!;
      await lendLanes(mainId, [busy.id]);

      for (const id of [mainId, childId]) {
        const board = await getPublicLaneBoard(id);
        expect(board.lanes).toHaveLength(4);
        expect(laneOf(board, busy.id)).toMatchObject({ lent: 'after_match', match: { id: busy.match!.id, event: 'main' } });
      }

      await playMatch(tx, mainId, busy.match!.id, 'opponent1');
      expect(laneOf(await getPublicLaneBoard(mainId), busy.id)).toMatchObject({
        lent: 'now', match: { event: 'second_chance', status: 'called' },
      });
    });
  });

  it.each(['created', 'pre-bracket'] as const)('only marks the lent lane while the second chance is %s', async (status) => {
    await withPair(async ({ tx, mainId, childId }) => {
      await setStatus(tx, childId, status);
      const lent = await lendOpenLane(tx, mainId);

      const board = await getPublicLaneBoard(mainId);
      expect(board.partner_event_id).toBeNull();
      expect(board.lanes).toHaveLength(4);
      expect(laneOf(board, lent)).toMatchObject({ lent: 'now', match: null });
      expect(onDeck(board)).toEqual([['main', 1], ['main', 2]]);
      expect(JSON.stringify(board)).not.toContain(childId);
      await expect(getPublicLaneBoard(childId)).rejects.toMatchObject({ name: 'NotFoundError' });
    });
  });

  it('shows only the borrowed lanes once the main event is completed, and nothing once both are', async () => {
    await withPair(async (pair) => {
      const { tx, mainId, childId } = pair;
      await startSecondChance(pair);
      const lent = await lendOpenLane(tx, mainId);
      const before = await getPublicLaneBoard(mainId);
      const mainPlayers = before.lanes.flatMap(({ match }) =>
        match?.event === 'main' ? match.sides.flatMap((side) => side.players) : []
      );
      expect(mainPlayers.length).toBeGreaterThan(0);
      await setStatus(tx, mainId, 'completed');

      const fromMain = await getPublicLaneBoard(mainId);
      const fromChild = await getPublicLaneBoard(childId);
      expect(fromMain).toMatchObject({ event_status: 'completed', partner_event_id: childId });
      expect(fromChild).toMatchObject({ event_status: 'bracket', partner_event_id: null });
      expect(fromMain.lanes).toEqual([
        expect.objectContaining({ id: lent, lent: 'now', match: expect.objectContaining({ event: 'second_chance' }) }),
      ]);
      // The queue is as long as the event has lanes: one.
      expect(onDeck(fromMain)).toEqual([['second_chance', 1]]);
      const visiblePlayers = fromMain.lanes.flatMap((lane) => lane.match?.sides.flatMap((side) => side.players) ?? []);
      const names = [...visiblePlayers.map((player) => player.name), ...fromMain.on_deck.flatMap((entry) => entry.teams.flat())];
      const numbers = [...visiblePlayers.map((player) => player.player_number), ...fromMain.on_deck.flatMap((entry) => entry.player_numbers!.flat())];
      for (const player of mainPlayers) {
        expect(names).not.toContain(player.name);
        expect(numbers).not.toContain(player.player_number);
      }
      expect(fromChild.lanes).toEqual(fromMain.lanes);
      expect(fromChild.on_deck).toEqual(fromMain.on_deck);

      await setStatus(tx, childId, 'completed');
      for (const id of [mainId, childId]) {
        expect(await getPublicLaneBoard(id)).toMatchObject({ partner_event_id: null, lanes: [], on_deck: [] });
      }
    });
  });

  it('shows the main event from a completed second chance', async () => {
    await withPair(async (pair) => {
      const { tx, mainId, childId } = pair;
      await startSecondChance(pair);
      await setStatus(tx, childId, 'completed');

      const board = await getPublicLaneBoard(childId);
      expect(board).toMatchObject({ event: 'second_chance', event_status: 'completed', partner_event_id: mainId });
      expect(board.lanes).toEqual((await getPublicLaneBoard(mainId)).lanes);
      expect(board.lanes).toHaveLength(4);
      expect(onDeck(board)).toEqual([['main', 1], ['main', 2]]);
    });
  });

  it('treats a partner in bracket status without a bracket as not in play', async () => {
    await withPair(async ({ tx, mainId, childId }) => {
      await setStatus(tx, childId, 'bracket');
      expect(await tx.select().from(bracket_stage).where(eq(bracket_stage.tournament_id, childId))).toEqual([]);

      const board = await getPublicLaneBoard(mainId);
      expect(board.partner_event_id).toBeNull();
      expect(board.lanes).toHaveLength(4);
      expect(onDeck(board)).toEqual([['main', 1], ['main', 2]]);
    });
  });

  it('ignores events linked some other way', async () => {
    await withPair(async (pair) => {
      const { tx, mainId, childId } = pair;
      await startSecondChance(pair);
      await tx.update(events).set({ link_type: 'side' }).where(eq(events.id, childId));

      expect(await getPublicLaneBoard(mainId)).toMatchObject({ event: 'main', partner_event_id: null });
      expect(await getPublicLaneBoard(childId)).toMatchObject({ event: 'main', partner_event_id: null, lanes: [] });
    });
  });
});
