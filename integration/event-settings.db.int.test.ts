import { and, eq } from 'drizzle-orm';
import { bracket_group, bracket_match, event_placements, events, teams } from '@/lib/db/schema';
import { withTransaction, type Executor } from '@/lib/db/tx';
import { getBracketWithTeams } from '@/lib/services/bracket/bracket-service';
import { updateEventSettingsTx } from '@/lib/services/event/event-service';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { getBracketSnapshot, seedBracket } from './db/seed';

const mockAuth: { pg?: Executor } = {};
jest.mock('@/lib/services/auth', () => ({
  authorizeEventAdmin: async () => ({ user: { id: 'integration-user' }, event: {}, pg: mockAuth.pg }),
}));

const db = createTestDb();
afterAll(() => closeDb(db));

async function decideGrandFinal(
  tx: Parameters<Parameters<typeof withRollback>[1]>[0],
  eventId: string
): Promise<void> {
  const snapshot = await getBracketSnapshot(tx, eventId);
  const grandFinal = snapshot.matches.find(
    (match) => match.group_number === 3 && match.round_number === 1 && match.number === 1
  );
  if (!grandFinal || snapshot.participants.length < 2) throw new Error('Grand final seed failed');
  await tx.update(bracket_match).set({
    status: 4,
    opponent1: { id: snapshot.participants[0].id, result: 'win' },
    opponent2: { id: snapshot.participants[1].id, result: 'loss' },
  }).where(eq(bracket_match.id, grandFinal.id));
}

describe('updateEventSettingsTx', () => {
  it('rejects an undecided bracket unless force is set', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 4 });
      await expect(updateEventSettingsTx(tx, event.eventId, { status: 'completed' }))
        .rejects.toMatchObject({ name: 'ConflictError' });

      const [before] = await tx.select({ status: events.status }).from(events).where(eq(events.id, event.eventId));
      expect(before.status).toBe('bracket');

      await updateEventSettingsTx(tx, event.eventId, { status: 'completed', force: true });
      const [after] = await tx.select({ status: events.status }).from(events).where(eq(events.id, event.eventId));
      expect(after.status).toBe('completed');
    });
  });

  it('ranks the teams still in an undecided bracket by their seeds', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 4 });
      const { participants } = await getBracketSnapshot(tx, event.eventId);
      const teamIds = participants.map((participant) => participant.team_id as string);
      // Seeds opposite to participant order, so ranking by id would fail.
      for (const [index, teamId] of teamIds.entries()) {
        await tx.update(teams).set({ seed: teamIds.length - index }).where(eq(teams.id, teamId));
      }

      await updateEventSettingsTx(tx, event.eventId, { status: 'completed', force: true });

      const placements = await tx.select().from(event_placements)
        .where(eq(event_placements.event_id, event.eventId)).orderBy(event_placements.placement);
      expect(placements.map(({ team_id, placement }) => [team_id, placement]))
        .toEqual([...teamIds].reverse().map((teamId, index) => [teamId, index + 1]));
    });
  });

  it('returns the stored placements of a completed event to admins, not a new ranking', async () => {
    await withRollback(db, async (tx) => {
      mockAuth.pg = tx;
      const event = await seedBracket(tx, { teams: 4 });
      expect((await getBracketWithTeams(event.eventId)).storedPlacements).toEqual([]);

      const { participants } = await getBracketSnapshot(tx, event.eventId);
      const [, , third, fourth] = participants.map((participant) => participant.team_id as string);
      await tx.update(events).set({ status: 'completed' }).where(eq(events.id, event.eventId));
      await tx.insert(event_placements).values([
        { event_id: event.eventId, team_id: fourth, placement: 1 },
        { event_id: event.eventId, team_id: third, placement: 2 },
      ]);

      const { storedPlacements } = await getBracketWithTeams(event.eventId);
      expect(storedPlacements).toHaveLength(2);
      expect(storedPlacements).toEqual(expect.arrayContaining([
        { teamId: fourth, placement: 1 },
        { teamId: third, placement: 2 },
      ]));
    });
  });

  it('completes a two-team double elimination from its only match', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 2 });
      const { matches, participants } = await getBracketSnapshot(tx, event.eventId);
      expect(matches).toHaveLength(1);
      await expect(updateEventSettingsTx(tx, event.eventId, { status: 'completed' }))
        .rejects.toMatchObject({ name: 'ConflictError' });

      const [loser, winner] = participants;
      await tx.update(bracket_match).set({
        status: 4,
        opponent1: { id: loser.id, result: 'loss' },
        opponent2: { id: winner.id, result: 'win' },
      }).where(eq(bracket_match.id, matches[0].id));
      await updateEventSettingsTx(tx, event.eventId, { status: 'completed' });

      const placements = await tx.select().from(event_placements)
        .where(eq(event_placements.event_id, event.eventId)).orderBy(event_placements.placement);
      expect(placements.map(({ team_id, placement }) => [team_id, placement]))
        .toEqual([[winner.team_id, 1], [loser.team_id, 2]]);
    });
  });

  it('keeps a larger bracket without its grand final undecided', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 4 });
      const { matches, participants, stageId } = await getBracketSnapshot(tx, event.eventId);
      for (const match of matches.filter((candidate) => candidate.group_number === 1)) {
        await tx.update(bracket_match).set({
          status: 4,
          opponent1: { id: participants[0].id, result: 'win' },
          opponent2: { id: participants[1].id, result: 'loss' },
        }).where(eq(bracket_match.id, match.id));
      }
      await tx.delete(bracket_group).where(and(eq(bracket_group.stage_id, stageId), eq(bracket_group.number, 3)));

      await expect(updateEventSettingsTx(tx, event.eventId, { status: 'completed' }))
        .rejects.toMatchObject({ name: 'ConflictError' });
    });
  });

  it('writes decided placements and completed status together', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 4 });
      await decideGrandFinal(tx, event.eventId);
      await updateEventSettingsTx(tx, event.eventId, { status: 'completed' });

      const [row] = await tx.select({ status: events.status }).from(events).where(eq(events.id, event.eventId));
      const placements = await tx.select().from(event_placements).where(eq(event_placements.event_id, event.eventId));
      expect(row.status).toBe('completed');
      expect(placements.map((placement) => placement.placement).sort()).toEqual([1, 2]);
    });
  });

  it('rolls back both placements and status when the transaction fails', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 4 });
      await decideGrandFinal(tx, event.eventId);

      await expect(withTransaction(tx, async (nested) => {
        await updateEventSettingsTx(nested, event.eventId, { status: 'completed' });
        throw new Error('forced failure');
      })).rejects.toThrow('forced failure');

      const [row] = await tx.select({ status: events.status }).from(events).where(eq(events.id, event.eventId));
      const placements = await tx.select().from(event_placements).where(eq(event_placements.event_id, event.eventId));
      expect(row.status).toBe('bracket');
      expect(placements).toHaveLength(0);
    });
  });
});
