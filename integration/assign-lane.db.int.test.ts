import { eq } from 'drizzle-orm';
import { bracket_match } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import { NotFoundError } from '@/lib/errors';
import { assignLaneToMatch } from '@/lib/services/bracket/bracket-service';
import { releaseLane } from '@/lib/services/lane';
import { MatchStatus } from '@/lib/types/bracket';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { getMatch } from './db/play';
import { getBracketSnapshot, seedBracket } from './db/seed';

let mockPg: Executor;
jest.mock('@/lib/services/auth/require-event-admin', () => ({
  requireEventAdmin: async () => ({ pg: mockPg, user: { id: null } }),
}));

const db = createTestDb();
afterAll(() => closeDb(db));

async function setup(tx: Executor, status: MatchStatus) {
  mockPg = tx;
  const { eventId } = await seedBracket(tx, { teams: 4 });
  const { matches, lanes } = await getBracketSnapshot(tx, eventId);
  const matchId = matches.find((m) => m.lane_id === lanes[0].id)!.id;
  await releaseLane(eventId, lanes[0].id, matchId);
  await tx.update(bracket_match).set({ status }).where(eq(bracket_match.id, matchId));
  return { eventId, matchId, laneId: lanes[0].id };
}

it.each([MatchStatus.Waiting, MatchStatus.Ready, MatchStatus.Running])(
  'assigns a lane to a two-team match with status %i',
  (status) => withRollback(db, async (tx) => {
    const { eventId, matchId, laneId } = await setup(tx, status);
    await assignLaneToMatch(eventId, matchId, laneId);
    expect(await getMatch(tx, matchId)).toMatchObject({ status, lane_id: laneId });
    expect((await getBracketSnapshot(tx, eventId)).lanes[0].status).toBe('occupied');
  })
);

it.each([
  [MatchStatus.Completed, 'This match is already finished'],
  [MatchStatus.Archived, 'This match is already finished'],
  [MatchStatus.Locked, "This match doesn't have two teams yet"],
] as const)('rejects status %i even with both teams present', (status, message) =>
  withRollback(db, async (tx) => {
    const { eventId, matchId, laneId } = await setup(tx, status);
    await expect(assignLaneToMatch(eventId, matchId, laneId)).rejects.toThrow(message);
    expect((await getMatch(tx, matchId)).lane_id).toBeNull();
    expect((await getBracketSnapshot(tx, eventId)).lanes[0].status).toBe('idle');
  }));

it.each([
  [MatchStatus.Waiting, 'opponent1'],
  [MatchStatus.Ready, 'opponent2'],
  [MatchStatus.Running, 'opponent1'],
] as const)('rejects status %i with an empty %s', (status, slot) =>
  withRollback(db, async (tx) => {
    const { eventId, matchId, laneId } = await setup(tx, status);
    await tx.update(bracket_match).set({ [slot]: { id: null } }).where(eq(bracket_match.id, matchId));
    await expect(assignLaneToMatch(eventId, matchId, laneId)).rejects.toThrow(
      "This match doesn't have two teams yet"
    );
    expect((await getMatch(tx, matchId)).lane_id).toBeNull();
    expect((await getBracketSnapshot(tx, eventId)).lanes[0].status).toBe('idle');
  }));

it('reports a missing match as not found and leaves the lane idle', () =>
  withRollback(db, async (tx) => {
    const { eventId, laneId } = await setup(tx, MatchStatus.Ready);
    await expect(assignLaneToMatch(eventId, -1, laneId)).rejects.toThrow(NotFoundError);
    expect((await getBracketSnapshot(tx, eventId)).lanes[0].status).toBe('idle');
  }));
