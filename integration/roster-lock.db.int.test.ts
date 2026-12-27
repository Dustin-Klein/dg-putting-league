import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { event_players, players, team_members, teams } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import { startBracket } from '@/lib/services/event/event-service';
import { addPlayerToEvent, createPlayerInEvent, removePlayerFromEvent } from '@/lib/services/event-player';
import { closeDb, createTestDb, waitForBlockedBy } from './db/harness';
import { buildDeterministicPairings, cleanupLeague, seedEvent, type SeededEvent } from './db/seed';

const mockAuth: { pg?: Executor } = {};
jest.mock('@/lib/services/auth', () => ({
  authorizeEventAdmin: async () => ({ user: { id: '00000000-0000-4000-8000-000000000001' }, event: {}, pg: mockAuth.pg }),
  authorizeEventView: async (eventId: string) => ({ user: null, event: { id: eventId }, isAdmin: true, pg: mockAuth.pg }),
}));

// The services get the Db itself, so each call commits on its own connection.
const db = createTestDb();
mockAuth.pg = db;

const ADD_REJECTED = 'Players can only be added to events in pre-bracket status';
const REMOVE_REJECTED = 'Players can only be removed from events in pre-bracket status';

let event: SeededEvent;
let latePlayerId: string;
let newEmail: string;
beforeEach(async () => {
  event = await seedEvent(db, { players: 4 });
  newEmail = `it-${randomUUID()}@example.test`;
  [{ id: latePlayerId }] = await db.insert(players).values({ full_name: 'Late Player' }).returning({ id: players.id });
});
afterEach(async () => {
  await cleanupLeague(db, { ...event, playerIds: [...event.playerIds, latePlayerId] });
  await db.delete(players).where(eq(players.email, newEmail));
});
afterAll(() => closeDb(db));

/** Start the bracket, and call `change` while that start still holds its locks. */
async function changeDuringStart(change: () => Promise<unknown>): Promise<PromiseSettledResult<unknown>> {
  const { poolAssignments, teamPairings } = buildDeterministicPairings(event);
  let outcome!: Promise<PromiseSettledResult<unknown>[]>;
  await db.transaction(async (tx) => {
    await startBracket(tx, event.eventId, poolAssignments, teamPairings);
    outcome = Promise.allSettled([change()]);
    await waitForBlockedBy(tx);
  });
  return (await outcome)[0];
}

async function expectRosterMatchesTeams() {
  const roster = await db.select({ id: event_players.id }).from(event_players).where(eq(event_players.event_id, event.eventId));
  const members = await db.select({ id: team_members.event_player_id }).from(team_members)
    .innerJoin(teams, eq(teams.id, team_members.team_id)).where(eq(teams.event_id, event.eventId));
  const expected = [...event.eventPlayerIds].sort();
  expect(roster.map((row) => row.id).sort()).toEqual(expected);
  expect(members.map((row) => row.id).sort()).toEqual(expected);
}

it('rejects adding a player while the bracket is starting', async () => {
  const outcome = await changeDuringStart(() => addPlayerToEvent(event.eventId, latePlayerId));
  await expectRosterMatchesTeams();
  expect(outcome).toMatchObject({ status: 'rejected', reason: { name: 'BadRequestError', message: ADD_REJECTED } });
});

it('rejects creating a player while the bracket is starting and leaves no stray player', async () => {
  const outcome = await changeDuringStart(() =>
    createPlayerInEvent(event.eventId, { name: 'Stray Player', email: newEmail, defaultPool: 'A' }));
  await expectRosterMatchesTeams();
  expect(await db.select({ id: players.id }).from(players).where(eq(players.email, newEmail))).toEqual([]);
  expect(outcome).toMatchObject({ status: 'rejected', reason: { name: 'BadRequestError', message: ADD_REJECTED } });
});

it('rejects removing a player while the bracket is starting', async () => {
  const outcome = await changeDuringStart(() => removePlayerFromEvent(event.eventId, event.eventPlayerIds[0]));
  await expectRosterMatchesTeams();
  expect(outcome).toMatchObject({ status: 'rejected', reason: { name: 'BadRequestError', message: REMOVE_REJECTED } });
});

it('adds, creates and removes players before the bracket starts', async () => {
  const added = await addPlayerToEvent(event.eventId, latePlayerId);
  const created = await createPlayerInEvent(event.eventId, { name: 'New Player', email: newEmail });
  await removePlayerFromEvent(event.eventId, event.eventPlayerIds[0]);

  const roster = await db.select({ id: event_players.id, distance: event_players.putt_distance_ft })
    .from(event_players).where(eq(event_players.event_id, event.eventId));
  expect(roster.map((row) => row.id).sort()).toEqual([...event.eventPlayerIds.slice(1), added.id, created.id].sort());
  expect(roster.every((row) => Number(row.distance) === 25)).toBe(true);
});
