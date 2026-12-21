import { and, eq } from 'drizzle-orm';
import { event_players, players, team_member_substitutions, team_members } from '@/lib/db/schema';
import { getEventWithPlayers } from '@/lib/repositories/event-repository.db';
import { fillByeDb, getOpenByesDb } from '@/lib/services/bracket/fill-bye';
import { substituteTeamMemberDb } from '@/lib/services/team/substitution';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { seedBracket } from './db/seed';

const db = createTestDb();
afterAll(() => closeDb(db));

it('keeps a substituted-out player with no frames off a late team, and reports them with the event', async () => {
  await withRollback(db, async (tx) => {
    const { eventId } = await seedBracket(tx, { teams: 7, laneCount: 1 });
    const summary = await getOpenByesDb(tx, eventId);
    const teamId = summary.byes[0].teamId!;
    const [outgoing] = await tx
      .select({ entryId: event_players.id, playerId: players.id, name: players.full_name })
      .from(team_members)
      .innerJoin(event_players, eq(event_players.id, team_members.event_player_id))
      .innerJoin(players, eq(players.id, event_players.player_id))
      .where(and(eq(team_members.team_id, teamId), eq(team_members.slot, 1)));
    const [incoming, partner] = await tx.insert(players)
      .values([{ full_name: 'Late Sub' }, { full_name: 'Late Partner' }])
      .returning({ id: players.id });

    const result = await substituteTeamMemberDb(tx, eventId, teamId, null, {
      outEventPlayerId: outgoing.entryId, playerId: incoming.id, reason: 'left_early',
    });
    expect(result.outEntryRemoved).toBe(true);

    await expect(fillByeDb(tx, eventId, {
      byeMatchId: summary.defaultByeMatchId!, playerIds: [outgoing.playerId, partner.id], payments: [null, null],
    })).rejects.toMatchObject({
      name: 'BadRequestError', message: 'That player was substituted out of this event and can’t come back in',
    });

    const recorded = expect.objectContaining({ out_player_id: outgoing.playerId, out_player_name: outgoing.name });
    const event = await getEventWithPlayers(tx, eventId, { includePaymentType: true });
    expect(event.teams.find((team) => team.id === teamId)!.substitutions).toEqual([recorded]);
    expect(event).not.toHaveProperty('past_substitutions');

    // Viewers who aren't admins get the substitution without the outgoing player's id.
    const viewerEvent = await getEventWithPlayers(tx, eventId, { includePaymentType: false });
    expect(viewerEvent.teams.find((team) => team.id === teamId)!.substitutions).toEqual([{
      slot: 1, out_player_name: outgoing.name, in_event_player_id: result.inEventPlayerId,
      reason: 'left_early', created_at: expect.any(String),
    }]);
    expect(viewerEvent).not.toHaveProperty('past_substitutions');

    // The incoming entry removed later: admins keep the row, viewers don't see it.
    await tx.update(team_member_substitutions).set({ in_event_player_id: null })
      .where(eq(team_member_substitutions.event_id, eventId));
    const teamSubs = async (admin: boolean) =>
      (await getEventWithPlayers(tx, eventId, { includePaymentType: admin })).teams.find((team) => team.id === teamId)!;
    expect((await teamSubs(true)).substitutions).toEqual([recorded]);
    expect(await teamSubs(false)).not.toHaveProperty('substitutions');

    // What a reopen leaves behind once the bracket has been started again.
    await tx.update(team_member_substitutions).set({ team_id: null, in_event_player_id: null })
      .where(eq(team_member_substitutions.event_id, eventId));
    const reopened = await getEventWithPlayers(tx, eventId, { includePaymentType: true });
    expect(reopened.past_substitutions).toEqual([recorded]);
    const reopenedForViewer = await getEventWithPlayers(tx, eventId, { includePaymentType: false });
    expect(reopenedForViewer).not.toHaveProperty('past_substitutions');
    expect(JSON.stringify(reopenedForViewer)).not.toContain(outgoing.playerId);
  });
});
