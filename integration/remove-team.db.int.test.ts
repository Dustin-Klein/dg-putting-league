import { eq } from 'drizzle-orm';
import { bracket_match, events, lanes } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import { manuallyAdvanceTeam, removeTeamFromMatch } from '@/lib/services/bracket/bracket-service';
import { startBracket } from '@/lib/services/event/event-service';
import { lendLanes, releaseLane } from '@/lib/services/lane';
import { MatchStatus } from '@/lib/types/bracket';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { getMatch, opponentId } from './db/play';
import { buildDeterministicPairings, getBracketSnapshot, seedBracket, seedEvent } from './db/seed';

let mockPg: Executor;
jest.mock('@/lib/services/auth', () => ({
  authorizeEventAdmin: async () => ({ pg: mockPg, user: { id: null } }),
}));

const db = createTestDb();
afterAll(() => closeDb(db));

async function setup(tx: Executor, laneCount = 1) {
  mockPg = tx;
  const event = await seedBracket(tx, { teams: 4, laneCount, bracketFormat: 'single_elimination' });
  const { matches } = await getBracketSnapshot(tx, event.eventId);
  const called = matches.find((match) => match.lane_id !== null)!;
  const other = matches.find((match) => match.status === MatchStatus.Ready && match.id !== called.id)!;
  return { ...event, called, other, laneId: called.lane_id! };
}

it('gives the lane to the next match and makes the rebuilt match ready again', () =>
  withRollback(db, async (tx) => {
    const { eventId, called, other, laneId } = await setup(tx);
    await removeTeamFromMatch(eventId, called.id, 'opponent1');
    expect(await getMatch(tx, called.id)).toMatchObject({
      status: MatchStatus.Waiting, lane_id: null, lane_assigned_at: null, opponent1: { id: null },
    });
    expect(await getMatch(tx, other.id)).toMatchObject({ lane_id: laneId });

    await manuallyAdvanceTeam(eventId, called.id, opponentId(called.opponent1)!, 'opponent1');
    expect(await getMatch(tx, called.id)).toMatchObject({ status: MatchStatus.Ready, lane_id: null });
  }));

it('leaves the lane idle when all other ready matches have lanes', () =>
  withRollback(db, async (tx) => {
    const { eventId, called, laneId } = await setup(tx, 2);
    await removeTeamFromMatch(eventId, called.id, 'opponent2');
    expect((await getBracketSnapshot(tx, eventId)).lanes).toContainEqual(
      expect.objectContaining({ id: laneId, status: 'idle' })
    );
  }));

it('honors pending maintenance before calling another match', () =>
  withRollback(db, async (tx) => {
    const { eventId, called, other, laneId } = await setup(tx);
    await tx.update(lanes).set({ maintenance_pending: true }).where(eq(lanes.id, laneId));
    await removeTeamFromMatch(eventId, called.id, 'opponent1');
    expect((await getBracketSnapshot(tx, eventId)).lanes[0]).toMatchObject({
      status: 'maintenance', maintenance_pending: false,
    });
    expect((await getMatch(tx, other.id)).lane_id).toBeNull();
  }));

it('hands a lent lane to the second chance instead of another main match', () =>
  withRollback(db, async (tx) => {
    const { eventId, leagueId, called, laneId } = await setup(tx);
    const child = await seedEvent(tx, { leagueId, players: 8 });
    await tx.update(events).set({ parent_event_id: eventId, link_type: 'second_chance' })
      .where(eq(events.id, child.eventId));
    const { poolAssignments, teamPairings } = buildDeterministicPairings(child);
    await startBracket(tx, child.eventId, poolAssignments, teamPairings);
    await lendLanes(eventId, [laneId]);
    expect((await getMatch(tx, called.id)).lane_id).toBe(laneId);

    await removeTeamFromMatch(eventId, called.id, 'opponent1');
    expect((await getBracketSnapshot(tx, eventId)).matches.every((m) => m.lane_id === null)).toBe(true);
    expect((await getBracketSnapshot(tx, child.eventId)).matches).toContainEqual(
      expect.objectContaining({ lane_id: laneId, status: MatchStatus.Ready })
    );
  }));

it('preserves archived status and leaves idle lanes alone when the match has no lane', () =>
  withRollback(db, async (tx) => {
    const { eventId, called, laneId, other } = await setup(tx);
    await releaseLane(eventId, laneId, called.id);
    await tx.update(bracket_match).set({ status: MatchStatus.Archived }).where(eq(bracket_match.id, other.id));
    await removeTeamFromMatch(eventId, other.id, 'opponent2');
    expect(await getMatch(tx, other.id)).toMatchObject({ status: MatchStatus.Archived, opponent2: { id: null } });
    expect((await getMatch(tx, called.id)).lane_id).toBeNull();
  }));
