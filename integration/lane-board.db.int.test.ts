import { and, eq, inArray } from 'drizzle-orm';
import { bracket_match, events, lanes, league_admins, leagues, match_frames, players } from '@/lib/db/schema';
import type { Tx } from '@/lib/db/tx';
import { getPublicLaneBoard } from '@/lib/services/bracket/lane-board';
import { startBracket } from '@/lib/services/event/event-service';
import { recordFrameScores } from '@/lib/services/scoring/score-submission';
import { MatchStatus } from '@/lib/types/bracket';
import type { LaneBoardMatch } from '@/lib/types/lane-board';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { scoreMatch } from './db/play';
import { buildDeterministicPairings, seedBracket, seedEvent, type SeededEvent } from './db/seed';
import { testUsers } from './db/users';

// Anonymous unless a test signs in; the real authorizeEventView runs against the test transaction.
const mockDb: { tx?: Tx; user: { id: string } | null } = { user: null };
jest.mock('@/lib/db/client', () => ({
  ...jest.requireActual('@/lib/db/client'),
  _getDb: () => mockDb.tx,
}));
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: mockDb.user }, error: null }) } }),
}));

const db = createTestDb();
const users = testUsers();
afterEach(() => {
  mockDb.user = null;
});
afterAll(async () => {
  await users.cleanup();
  await closeDb(db);
});

function withBoard(fn: (tx: Tx) => Promise<void>) {
  return withRollback(db, async (tx) => {
    mockDb.tx = tx;
    await fn(tx);
  });
}

async function boardMatches(eventId: string): Promise<LaneBoardMatch[]> {
  return (await getPublicLaneBoard(eventId)).lanes.flatMap((lane) => lane.match ?? []);
}

/** Putts for one frame, first side then second, in slot order; null leaves the player unscored. */
async function score(tx: Tx, event: SeededEvent, match: LaneBoardMatch, frameNumber: number, putts: Array<number | null>) {
  const players = match.sides.flatMap((side) => side.players);
  await recordFrameScores(tx, {
    eventId: event.eventId,
    matchId: match.id,
    frameNumber,
    scorer: 'public',
    scores: players.flatMap((player, i) =>
      putts[i] == null ? [] : [{ event_player_id: player.id, putts_made: putts[i] }]
    ),
  });
}

describe('lane board', () => {
  it('calls Ready and Waiting matches to their lanes and lists the next two on deck', async () => {
    await withBoard(async (tx) => {
      const event = await seedBracket(tx, { teams: 8, laneCount: 2 });
      const [first, second] = await boardMatches(event.eventId);
      await tx.update(bracket_match).set({ status: MatchStatus.Waiting }).where(eq(bracket_match.id, second.id));
      const [league] = await tx.select().from(leagues).where(eq(leagues.id, event.leagueId));

      const board = await getPublicLaneBoard(event.eventId);

      expect(board).toMatchObject({
        title: league.name, event: 'main', event_status: 'bracket', partner_event_id: null,
      });
      expect(board.lanes.map((lane) => [lane.label, lane.maintenance, lane.lent, lane.match?.id, lane.match?.status])).toEqual([
        ['Lane 1', false, null, first.id, 'called'],
        ['Lane 2', false, null, second.id, 'called'],
      ]);
      expect(board.lanes[0].match).toMatchObject({
        event: 'main', round_name: 'WB Round 1', regulation_frames: 5, frames: [],
      });
      expect(board.on_deck.map(({ event: side, position }) => [side, position])).toEqual([['main', 1], ['main', 2]]);

      const names = [
        ...board.lanes.flatMap((lane) => lane.match!.sides.flatMap((side) => side.players.map((p) => p.name))),
        ...board.on_deck.flatMap((entry) => entry.teams.flat()),
      ];
      expect(names.sort()).toEqual([...event.playerNames].sort());
      const rows = await tx.select({ name: players.full_name, number: players.player_number })
        .from(players).where(inArray(players.id, event.playerIds));
      const byName = new Map(rows.map((row) => [row.name, row.number]));
      for (const lane of board.lanes) {
        for (const player of lane.match!.sides.flatMap((side) => side.players)) {
          expect(player.player_number).toBe(byName.get(player.name));
        }
      }
      for (const entry of board.on_deck) {
        expect(entry.player_numbers).toEqual(entry.teams.map((team) => team.map((name) => byName.get(name))));
        expect(entry.short_teams!.map((team) => team.length)).toEqual(entry.teams.map((team) => team.length));
      }
      expect(JSON.stringify(board)).not.toMatch(/email|payment_type|access_code/);
      expect(JSON.stringify(board)).not.toContain(event.accessCode);
    });
  });

  it('shortens names, except for players of the night who would share a short one', async () => {
    await withBoard(async (tx) => {
      const event = await seedBracket(tx, { teams: 8, laneCount: 1 });
      const before = await getPublicLaneBoard(event.eventId);
      const [onLane, partner] = before.lanes[0].match!.sides[0].players;
      const rename = (id: string, full_name: string) => tx.update(players).set({ full_name }).where(eq(players.id, id));
      await rename(onLane.player_id, 'Chris Baker');
      await rename(partner.player_id, 'Dana Uhlman');

      const first = async () => (await getPublicLaneBoard(event.eventId)).lanes[0].match!.sides[0].players.map((p) => p.short_name);
      expect(await first()).toEqual(['C. Baker', 'D. Uhlman']);

      const shown = new Set([
        ...before.lanes[0].match!.sides.flatMap((side) => side.players.map((p) => p.name)),
        ...before.on_deck.flatMap((entry) => entry.teams.flat()),
      ]);
      const waiting = event.playerIds.find((_, i) => !shown.has(event.playerNames[i]))!;
      await rename(waiting, 'Cody baker');
      expect(await first()).toEqual(['Chris Baker', 'D. Uhlman']);
    });
  });

  it('shows every player of a match in play, a partly scored frame and overtime', async () => {
    await withBoard(async (tx) => {
      const event = await seedBracket(tx, { teams: 4, bracketFrameCount: 2 });
      const [called] = await boardMatches(event.eventId);
      await score(tx, event, called, 1, [3, 2, 2, 3]);
      await score(tx, event, called, 2, [1, 1, 0, null]);
      // Created before anyone has a score in it.
      await tx.insert(match_frames).values({ bracket_match_id: called.id, frame_number: 3, is_overtime: true });

      const [[a, b], [c, d]] = called.sides.map((side) => side.players.map((player) => player.id));
      const [partial] = await boardMatches(event.eventId);
      expect(partial).toMatchObject({ id: called.id, status: 'playing' });
      expect(partial.sides.map((side) => side.score)).toEqual([8, 6]);
      expect(partial.frames).toEqual([
        {
          number: 1,
          overtime: false,
          scores: {
            [a]: { points: 4, perfect: true },
            [b]: { points: 2, perfect: false },
            [c]: { points: 2, perfect: false },
            [d]: { points: 4, perfect: true },
          },
        },
        {
          number: 2,
          overtime: false,
          scores: {
            [a]: { points: 1, perfect: false },
            [b]: { points: 1, perfect: false },
            [c]: { points: 0, perfect: false },
          },
        },
      ]);

      await score(tx, event, called, 2, [1, 1, 0, 2]);
      await score(tx, event, called, 3, [1, null, null, null]);
      const [overtime] = await boardMatches(event.eventId);
      expect(overtime.sides.map((side) => side.score)).toEqual([9, 8]);
      expect(overtime.frames.map((frame) => [frame.number, frame.overtime])).toEqual([[1, false], [2, false], [3, true]]);
    });
  });

  it('counts three putts as perfect without the bonus, and takes totals from a manual score', async () => {
    await withBoard(async (tx) => {
      const event = await seedBracket(tx, { teams: 2, bonusPointEnabled: false });
      const [called] = await boardMatches(event.eventId);
      await score(tx, event, called, 1, [3, 2, 1, 1]);
      const perfect = called.sides[0].players[0].id;
      const [playing] = await boardMatches(event.eventId);
      expect(playing.frames[0].scores[perfect]).toEqual({ points: 3, perfect: true });
      expect(playing.sides.map((side) => side.score)).toEqual([5, 2]);

      const [row] = await tx.select().from(bracket_match).where(eq(bracket_match.id, called.id));
      await tx
        .update(bracket_match)
        .set({ opponent1: { ...(row.opponent1 as object), score: 17 } })
        .where(eq(bracket_match.id, called.id));
      expect((await boardMatches(event.eventId))[0].sides.map((side) => side.score)).toEqual([17, 2]);
    });
  });

  it('shows singles matches with one player a side', async () => {
    await withBoard(async (tx) => {
      const event = await seedEvent(tx, { players: 2 });
      await tx.update(events).set({ team_size: 1 }).where(eq(events.id, event.eventId));
      const { poolAssignments: playerScores, teamPairings: [pairing] } = buildDeterministicPairings(event);
      const singles = event.eventPlayerIds.map((eventPlayerId, i) => ({
        ...pairing, seed: i + 1, poolCombo: event.playerNames[i], members: [{ eventPlayerId, slot: 1 }],
      }));
      await startBracket(tx, event.eventId, undefined, singles, playerScores);
      const [called] = await boardMatches(event.eventId);
      await score(tx, event, called, 1, [2, 1]);

      const [match] = await boardMatches(event.eventId);
      expect(match.sides.map((side) => side.players.length)).toEqual([1, 1]);
      expect(match.sides.flatMap((side) => side.players.map((p) => p.name)).sort()).toEqual([...event.playerNames].sort());
      expect(Object.keys(match.frames[0].scores).sort()).toEqual([...event.eventPlayerIds].sort());
    });
  });

  it('orders lanes by number and shows open and maintenance lanes without a match', async () => {
    await withBoard(async (tx) => {
      const event = await seedBracket(tx, { teams: 4, laneCount: 10 });
      const label = (name: string) => and(eq(lanes.event_id, event.eventId), eq(lanes.label, name));
      // Matches start on arbitrary lanes; put them on lanes 1 and 2.
      const laneIds = (await getPublicLaneBoard(event.eventId)).lanes.map((lane) => lane.id);
      const matches = await boardMatches(event.eventId);
      await tx.update(bracket_match).set({ lane_id: null }).where(eq(bracket_match.event_id, event.eventId));
      for (const [i, match] of matches.entries()) {
        await tx.update(bracket_match).set({ lane_id: laneIds[i] }).where(eq(bracket_match.id, match.id));
      }
      await tx.update(lanes).set({ status: 'maintenance' }).where(label('Lane 9'));
      // Occupied by status only: no match means open.
      await tx.update(lanes).set({ status: 'occupied' }).where(label('Lane 10'));

      const board = await getPublicLaneBoard(event.eventId);
      expect(board.lanes.map((lane) => lane.label)).toEqual(Array.from({ length: 10 }, (_, i) => `Lane ${i + 1}`));
      expect(board.lanes.map((lane) => lane.match?.id ?? null).slice(0, 3)).toEqual([matches[0].id, matches[1].id, null]);
      expect(board.lanes[8]).toMatchObject({ maintenance: true, match: null });
      expect(board.lanes[9]).toMatchObject({ maintenance: false, match: null });
    });
  });

  it('has no lanes once the event is completed', async () => {
    await withBoard(async (tx) => {
      const event = await seedBracket(tx, { teams: 4, laneCount: 2 });
      const [match] = await boardMatches(event.eventId);
      await scoreMatch(tx, event.eventId, match.id, 'opponent1', 1);
      await tx.update(events).set({ status: 'completed' }).where(eq(events.id, event.eventId));

      expect(await getPublicLaneBoard(event.eventId)).toMatchObject({
        event_status: 'completed', partner_event_id: null, lanes: [], on_deck: [],
      });
    });
  });

  it('is not found for anonymous viewers before bracket play', async () => {
    await withBoard(async (tx) => {
      const event = await seedEvent(tx, { players: 4 });
      await expect(getPublicLaneBoard(event.eventId)).rejects.toMatchObject({ name: 'NotFoundError' });
      // Public for qualification, but still not for the bracket.
      await tx.update(events).set({ qualification_round_enabled: true }).where(eq(events.id, event.eventId));
      await expect(getPublicLaneBoard(event.eventId)).rejects.toMatchObject({ name: 'NotFoundError' });
    });
  });

  it('is empty for an admin before bracket play', async () => {
    const admin = await users.create();
    await withBoard(async (tx) => {
      const event = await seedEvent(tx, { players: 4, laneCount: 2 });
      await tx.insert(league_admins).values({ league_id: event.leagueId, user_id: admin.id, role: 'owner' });
      mockDb.user = admin;

      expect(await getPublicLaneBoard(event.eventId)).toMatchObject({
        event_status: 'pre-bracket', lanes: [], on_deck: [],
      });
    });
  });
});
