import { and, eq, inArray } from 'drizzle-orm';
import {
  bracket_stage,
  event_players,
  events,
  frame_results,
  lanes,
  players,
  qualification_frames,
  qualification_rounds,
  team_member_substitutions,
  team_members,
  teams,
} from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import { buildMatchNumbers } from '@/lib/brackets/match-numbering';
import { listSubbedOutEventPlayerIds, wasSubbedOut } from '@/lib/repositories/team-repository.db';
import { fillByeDb, getOpenByesDb } from '@/lib/services/bracket/fill-bye';
import { reopenRegistrationDb } from '@/lib/services/event/reopen-registration';
import { substituteTeamMemberDb } from '@/lib/services/team/substitution';
import { recordFrameScores } from '@/lib/services/scoring/score-submission';
import { MatchStatus } from '@/lib/types/bracket';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { cleanupLeague, getBracketSnapshot, getParticipantPlayers, seedBracket, type BracketSnapshot } from './db/seed';
import { expectLaneInvariants, opponentId, playMatch, playOutBracket, playableMatches } from './db/play';

import { previewTeams, startBracketPlay } from '@/lib/services/event/event-service';
import { getEventWithPlayers } from '@/lib/repositories/event-repository.db';

const mockAdmin: { tx?: Executor } = {};
jest.mock('@/lib/services/auth', () => ({
  ...jest.requireActual('@/lib/services/auth'),
  authorizeEventAdmin: async () => ({ pg: mockAdmin.tx, user: { id: null } }),
}));

const db = createTestDb();
afterAll(() => closeDb(db));

const higherSeedWins = (match: { opponent1: unknown; opponent2: unknown }) =>
  ((match.opponent1 as { id: number }).id < (match.opponent2 as { id: number }).id ? 'opponent1' : 'opponent2');

async function newPlayers(ex: Executor, count: number): Promise<string[]> {
  const rows = await ex
    .insert(players)
    .values(Array.from({ length: count }, (_, i) => ({ full_name: `Late ${i + 1} ${Math.random().toString(36).slice(2, 8)}` })))
    .returning({ id: players.id });
  return rows.map((row) => row.id);
}

/** Entries toward the payout and the payment on each, which a substitution must leave alone. */
async function payoutLedger(ex: Executor, eventId: string) {
  const rows = await ex
    .select({ payment_type: event_players.payment_type })
    .from(event_players)
    .where(and(eq(event_players.event_id, eventId), eq(event_players.counts_toward_payout, true)));
  const ledger: Record<string, number> = {};
  for (const row of rows) ledger[row.payment_type ?? 'unpaid'] = (ledger[row.payment_type ?? 'unpaid'] ?? 0) + 1;
  return { entries: rows.length, ledger };
}

function numbersOf(snapshot: BracketSnapshot) {
  const groups = [...new Map(snapshot.matches.map((m) => [m.group_id, { id: m.group_id, number: m.group_number }])).values()];
  const rounds = [...new Map(snapshot.matches.map((m) => [m.round_id, { id: m.round_id, group_id: m.group_id, number: m.round_number }])).values()];
  return buildMatchNumbers(groups, rounds, snapshot.matches);
}

async function teamOfParticipant(ex: Executor, snapshot: BracketSnapshot, participantId: number) {
  const teamId = snapshot.participants.find((p) => p.id === participantId)!.team_id!;
  const members = await ex.select().from(team_members).where(eq(team_members.team_id, teamId));
  return { teamId, members: members.sort((a, b) => a.slot - b.slot) };
}

describe('substituting a player during bracket play', () => {
  it('puts the incoming player in the slot with their own entry and drops an outgoing entry with no frames', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 6, laneCount: 2 });
      const snapshot = await getBracketSnapshot(tx, event.eventId);
      const waiting = snapshot.matches.find((m) => m.status === MatchStatus.Ready && m.lane_id == null)
        ?? snapshot.matches.find((m) => m.status === MatchStatus.Ready)!;
      const { teamId, members } = await teamOfParticipant(tx, snapshot, opponentId(waiting.opponent1)!);
      const [incoming] = await newPlayers(tx, 1);
      const outgoing = members[1];
      await tx.update(event_players).set({ payment_type: 'electronic' }).where(eq(event_players.id, outgoing.event_player_id));
      const [outEntry] = await tx.select().from(event_players).where(eq(event_players.id, outgoing.event_player_id));
      const before = await payoutLedger(tx, event.eventId);

      const result = await substituteTeamMemberDb(tx, event.eventId, teamId, null, {
        outEventPlayerId: outgoing.event_player_id,
        playerId: incoming,
        reason: 'missed_registration',
      });

      expect(result.outEntryRemoved).toBe(true);
      const after = await tx.select().from(team_members).where(eq(team_members.team_id, teamId));
      expect(after.map((m) => m.event_player_id).sort()).toEqual([members[0].event_player_id, result.inEventPlayerId].sort());
      expect(after.find((m) => m.event_player_id === result.inEventPlayerId)!.slot).toBe(outgoing.slot);
      const [inEntry] = await tx.select().from(event_players).where(eq(event_players.id, result.inEventPlayerId));
      expect(inEntry).toMatchObject({ player_id: incoming, pool: outEntry.pool, payment_type: 'electronic', counts_toward_payout: true, zone: null });
      expect(await tx.select().from(event_players).where(eq(event_players.id, outgoing.event_player_id))).toHaveLength(0);
      expect(await payoutLedger(tx, event.eventId)).toEqual(before);
      const [team] = await tx.select({ name: teams.pool_combo }).from(teams).where(eq(teams.id, teamId));
      const [incomingName] = await tx.select({ name: players.full_name }).from(players).where(eq(players.id, incoming));
      expect(team.name).toContain(incomingName.name);
      const [record] = await tx.select().from(team_member_substitutions).where(eq(team_member_substitutions.team_id, teamId));
      expect(record).toMatchObject({ out_player_id: outEntry.player_id, out_event_player_id: null, reason: 'missed_registration' });
    });
  });

  it('keeps the outgoing entry once it has frames, and refuses while the team is playing', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 4, laneCount: 2 });
      const snapshot = await getBracketSnapshot(tx, event.eventId);
      const [first] = playableMatches(snapshot);
      const participant = opponentId(first.opponent1)!;
      const { teamId, members } = await teamOfParticipant(tx, snapshot, participant);
      const [incoming] = await newPlayers(tx, 1);

      // One frame in: the match is running.
      const team1 = await getParticipantPlayers(tx, event.eventId, participant);
      const team2 = await getParticipantPlayers(tx, event.eventId, opponentId(first.opponent2)!);
      await recordFrameScores(tx, {
        eventId: event.eventId,
        matchId: first.id,
        frameNumber: 1,
        scorer: 'public',
        scores: [...team1, ...team2].map((id) => ({ event_player_id: id, putts_made: 2 })),
      });
      await expect(substituteTeamMemberDb(tx, event.eventId, teamId, null, {
        outEventPlayerId: members[0].event_player_id,
        playerId: incoming,
        reason: 'injury',
      })).rejects.toMatchObject({ name: 'ConflictError' });

      await playMatch(tx, event.eventId, first.id, 'opponent1');
      const before = await payoutLedger(tx, event.eventId);
      const result = await substituteTeamMemberDb(tx, event.eventId, teamId, null, {
        outEventPlayerId: members[0].event_player_id,
        playerId: incoming,
        reason: 'left_early',
      });
      expect(result.outEntryRemoved).toBe(false);
      expect(await tx.select().from(event_players).where(eq(event_players.id, members[0].event_player_id))).toHaveLength(1);
      // The outgoing entry keeps the fee; the substitute plays free and adds no payout entry.
      const [inEntry] = await tx.select().from(event_players).where(eq(event_players.id, result.inEventPlayerId));
      expect(inEntry).toMatchObject({ payment_type: 'waived', counts_toward_payout: false });
      expect(await payoutLedger(tx, event.eventId)).toEqual(before);

      // The player who left can't come back in.
      const [outEntry] = await tx.select().from(event_players).where(eq(event_players.id, members[0].event_player_id));
      await expect(substituteTeamMemberDb(tx, event.eventId, teamId, null, {
        outEventPlayerId: result.inEventPlayerId,
        playerId: outEntry.player_id,
        reason: 'wrong_player',
      })).rejects.toMatchObject({ name: 'BadRequestError' });

      // Replacing the substitute before they putt passes their free place on.
      const [third] = await newPlayers(tx, 1);
      const second = await substituteTeamMemberDb(tx, event.eventId, teamId, null, {
        outEventPlayerId: result.inEventPlayerId,
        playerId: third,
        reason: 'wrong_player',
      });
      expect(second.outEntryRemoved).toBe(true);
      const [thirdEntry] = await tx.select().from(event_players).where(eq(event_players.id, second.inEventPlayerId));
      expect(thirdEntry).toMatchObject({ payment_type: 'waived', counts_toward_payout: false });
      expect(await payoutLedger(tx, event.eventId)).toEqual(before);

      // The incoming player's next match is scored with their entry.
      await playOutBracket(tx, event.eventId, higherSeedWins);
      expect(await getParticipantPlayers(tx, event.eventId, participant)).toContain(second.inEventPlayerId);
    });
  });

  it('leaves a substitute’s existing entry and the outgoing entry as they are', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 4, laneCount: 2 });
      const snapshot = await getBracketSnapshot(tx, event.eventId);
      const [first] = playableMatches(snapshot);
      const { teamId, members } = await teamOfParticipant(tx, snapshot, opponentId(first.opponent1)!);
      const [incoming] = await newPlayers(tx, 1);
      const [ownEntry] = await tx.insert(event_players)
        .values({ event_id: event.eventId, player_id: incoming, putt_distance_ft: '15', payment_type: 'cash' })
        .returning();
      const before = await payoutLedger(tx, event.eventId);

      const result = await substituteTeamMemberDb(tx, event.eventId, teamId, null, {
        outEventPlayerId: members[0].event_player_id,
        playerId: incoming,
        reason: 'missed_registration',
      });

      expect(result).toEqual({ inEventPlayerId: ownEntry.id, outEntryRemoved: false });
      const [inEntry] = await tx.select().from(event_players).where(eq(event_players.id, ownEntry.id));
      expect(inEntry).toMatchObject({ payment_type: 'cash', counts_toward_payout: true });
      expect(await payoutLedger(tx, event.eventId)).toEqual(before);
    });
  });
});

describe('filling a Round 1 bye', () => {
  it('enters a new team against the bye team, keeps match ids and numbers, and plays out', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 7, laneCount: 2 });
      const before = await getBracketSnapshot(tx, event.eventId);
      const numbersBefore = numbersOf(before);

      const summary = await getOpenByesDb(tx, event.eventId);
      expect(summary.byes).toHaveLength(1);
      expect(summary.byes[0]).toMatchObject({ open: true, seed: 1 });
      expect(summary.defaultByeMatchId).toBe(summary.byes[0].byeMatchId);

      const result = await fillByeDb(tx, event.eventId, {
        byeMatchId: summary.defaultByeMatchId!,
        playerIds: await newPlayers(tx, 2),
        payments: ['cash', 'electronic'],
      });
      expect(result.seed).toBe(8);

      const after = await getBracketSnapshot(tx, event.eventId);
      expect(after.matches.map((m) => m.id).sort()).toEqual(before.matches.map((m) => m.id).sort());
      const filled = after.matches.find((m) => m.id === summary.defaultByeMatchId)!;
      expect(opponentId(filled.opponent1)).not.toBeNull();
      expect(opponentId(filled.opponent2)).not.toBeNull();
      expect(filled.status).toBe(MatchStatus.Ready);

      expect(numbersOf(after).size).toBe(numbersBefore.size + 2);
      expect((await getOpenByesDb(tx, event.eventId)).byes).toHaveLength(0);

      const [team] = await tx.select().from(teams).where(eq(teams.id, result.teamId));
      expect(team.seed).toBe(8);
      expectLaneInvariants(after);
      await playOutBracket(tx, event.eventId, higherSeedWins);
      expectLaneInvariants(await getBracketSnapshot(tx, event.eventId));
    });
  });

  it('closes the bye once the bye team has played its next match', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 7, laneCount: 3 });
      const [bye] = (await getOpenByesDb(tx, event.eventId)).byes;
      // Play Round 1, then the bye team's Round 2 match.
      for (let i = 0; i < 4; i++) {
        const snapshot = await getBracketSnapshot(tx, event.eventId);
        const next = playableMatches(snapshot).sort((a, b) => a.id - b.id)[0];
        if (!next) break;
        await playMatch(tx, event.eventId, next.id, higherSeedWins(next));
      }
      const summary = await getOpenByesDb(tx, event.eventId);
      expect(summary.byes.find((b) => b.byeMatchId === bye.byeMatchId)?.open).toBe(false);
      await expect(fillByeDb(tx, event.eventId, {
        byeMatchId: bye.byeMatchId,
        playerIds: await newPlayers(tx, 2),
        payments: [null, null],
      })).rejects.toMatchObject({ name: 'ConflictError' });
    });
  });
});

describe('reopening registration', () => {
  it('keeps both former entries in A → B → C out of kept teams, redraws and manual teams', async () => {
    await withRollback(db, async (tx) => {
      mockAdmin.tx = tx;
      const { eventId, eventPlayerIds, playerIds } = await seedBracket(tx, { teams: 4, laneCount: 2 });
      const a = eventPlayerIds[0];
      const [member] = await tx.select().from(team_members).where(eq(team_members.event_player_id, a));
      const ledger = await payoutLedger(tx, eventId);
      const [round] = await tx.insert(qualification_rounds).values({ event_id: eventId, frame_count: 2, status: 'completed' })
        .returning({ id: qualification_rounds.id });
      const frame = (id: string, n = 1) => ({
        qualification_round_id: round.id, event_id: eventId, event_player_id: id,
        frame_number: n, putts_made: 2, points_earned: 2, putt_distance_ft: '25',
      });
      const [b, c] = await newPlayers(tx, 2);
      const swap = (outEventPlayerId: string, playerId: string) =>
        substituteTeamMemberDb(tx, eventId, member.team_id, null, { outEventPlayerId, playerId, reason: 'left_early' });
      await tx.insert(qualification_frames).values(frame(a));
      const first = await swap(a, b);
      await tx.insert(qualification_frames).values(frame(first.inEventPlayerId));
      const second = await swap(first.inEventPlayerId, c);
      const eligible = [...eventPlayerIds.slice(1), second.inEventPlayerId];
      await tx.insert(qualification_frames).values(eligible.flatMap(id => [frame(id), frame(id, 2)]));
      await tx.update(events).set({ qualification_round_enabled: true, qualification_frame_count: 2 }).where(eq(events.id, eventId));
      const frames = () => tx.select().from(qualification_frames).where(eq(qualification_frames.event_id, eventId))
        .orderBy(qualification_frames.id);
      const before = await frames();

      for (const keepTeams of [true, false]) {
        await reopenRegistrationDb(tx, eventId, { keepTeams });
        expect(await getEventWithPlayers(tx, eventId)).not.toHaveProperty('substituted_out_ids');
        const preview = await previewTeams(eventId);
        const revision = { qualificationRevision: preview.qualificationRevision };
        expect(preview.players.map(p => p.eventPlayerId).sort()).toEqual([...eligible].sort());
        if (keepTeams) expect(preview.keptTeamCount).toBe(4);
        const pools = preview.players.map(p => ({ eventPlayerId: p.eventPlayerId, pool: p.pool!, pfaScore: p.pfaScore }));
        const badTeams = structuredClone(preview.teamPairings);
        badTeams[0].members[0].eventPlayerId = a;
        await expect(startBracketPlay(eventId, pools, badTeams, revision)).rejects.toMatchObject({ name: 'ConflictError' });
        const badPools = [{ ...pools[0], eventPlayerId: a }, ...pools.slice(1)];
        await expect(startBracketPlay(eventId, badPools, preview.teamPairings, revision)).rejects.toMatchObject({ name: 'ConflictError' });
        const started = keepTeams
          ? await startBracketPlay(eventId, pools, preview.teamPairings, revision)
          : await startBracketPlay(eventId, undefined, preview.teamPairings, { ...revision, teamAssignment: 'manual' });
        const members = started.teams!.flatMap(t => t.team_members);
        expect(members.map(m => m.event_player_id).sort()).toEqual([...eligible].sort());
        const team = started.teams![0];
        await expect(substituteTeamMemberDb(tx, eventId, team.id, null, {
          outEventPlayerId: team.team_members[0].event_player_id, playerId: playerIds[0], reason: 'left_early',
        })).rejects.toThrow('was substituted out');
        expect(await frames()).toEqual(before);
        expect(await payoutLedger(tx, eventId)).toEqual(ledger);
        expect(started.players.find(p => p.id === a)).toMatchObject({ payment_type: 'cash', counts_toward_payout: true });
      }
    });
  });

  it('keeps A → B → C history through removal of B and reopening, until the event is deleted', async () => {
    await withRollback(db, async (tx) => {
      const { eventId } = await seedBracket(tx, { teams: 4, laneCount: 2 });
      const snapshot = await getBracketSnapshot(tx, eventId);
      const { teamId, members } = await teamOfParticipant(tx, snapshot, opponentId(playableMatches(snapshot)[0].opponent1)!);
      const a = members[0].event_player_id;
      const [entry] = await tx.select().from(event_players).where(eq(event_players.id, a));
      const [round] = await tx.insert(qualification_rounds).values({ event_id: eventId, status: 'completed' })
        .returning({ id: qualification_rounds.id });
      await tx.insert(qualification_frames).values({
        qualification_round_id: round.id, event_id: eventId, event_player_id: a,
        frame_number: 1, putts_made: 2, points_earned: 2, putt_distance_ft: '25',
      });

      const [b, c] = await newPlayers(tx, 2);
      const swap = (outEventPlayerId: string, playerId: string) =>
        substituteTeamMemberDb(tx, eventId, teamId, null, { outEventPlayerId, playerId, reason: 'left_early' });
      const first = await swap(a, b);
      const second = await swap(first.inEventPlayerId, c);
      expect(second.outEntryRemoved).toBe(true);
      await expect(swap(second.inEventPlayerId, entry.player_id)).rejects.toThrow('was substituted out');

      await reopenRegistrationDb(tx, eventId, { keepTeams: true });
      const history = () => tx.select().from(team_member_substitutions).where(eq(team_member_substitutions.event_id, eventId));
      expect(await history()).toEqual(expect.arrayContaining([
        expect.objectContaining({ team_id: null, out_event_player_id: a, in_event_player_id: null }),
        expect.objectContaining({ team_id: null, out_player_id: b, out_event_player_id: null, in_event_player_id: second.inEventPlayerId }),
      ]));
      expect(await listSubbedOutEventPlayerIds(tx, eventId)).toEqual([a]);
      expect(await wasSubbedOut(tx, eventId, entry.player_id)).toBe(true);
      expect(await wasSubbedOut(tx, eventId, b)).toBe(true);

      await tx.delete(events).where(eq(events.id, eventId));
      expect(await history()).toEqual([]);
    });
  });

  it('goes back to pre-bracket with players kept, the bracket and teams removed and the teams remembered', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 4, laneCount: 2 });
      const result = await reopenRegistrationDb(tx, event.eventId, { keepTeams: true });
      expect(result).toEqual({ keptTeams: 4, discardedMatches: 0 });

      const [row] = await tx.select({ status: events.status, draft: events.reopened_team_draft }).from(events)
        .where(eq(events.id, event.eventId));
      expect(row.status).toBe('pre-bracket');
      expect(row.draft).toHaveLength(4);
      expect(await tx.select().from(bracket_stage).where(eq(bracket_stage.tournament_id, event.eventId))).toHaveLength(0);
      expect(await tx.select().from(teams).where(eq(teams.event_id, event.eventId))).toHaveLength(0);
      const entries = await tx.select().from(event_players).where(eq(event_players.event_id, event.eventId));
      expect(entries).toHaveLength(8);
      expect(entries.every((e) => e.pool === null && e.payment_type === 'cash')).toBe(true);
      const laneRows = await tx.select().from(lanes).where(eq(lanes.event_id, event.eventId));
      expect(laneRows.every((lane) => lane.status === 'idle')).toBe(true);
    });
  });

  it('once a frame is scored, refuses unless told to delete the scores, then deletes them', async () => {
    await withRollback(db, async (tx) => {
      const event = await seedBracket(tx, { teams: 4, laneCount: 2 });
      const [first] = playableMatches(await getBracketSnapshot(tx, event.eventId));
      const team1 = await getParticipantPlayers(tx, event.eventId, opponentId(first.opponent1)!);
      const team2 = await getParticipantPlayers(tx, event.eventId, opponentId(first.opponent2)!);
      await recordFrameScores(tx, {
        eventId: event.eventId,
        matchId: first.id,
        frameNumber: 1,
        scorer: 'public',
        scores: [...team1, ...team2].map((id) => ({ event_player_id: id, putts_made: 1 })),
      });
      await expect(reopenRegistrationDb(tx, event.eventId, { keepTeams: false }))
        .rejects.toMatchObject({ name: 'ConflictError' });
      // A finished match too, so the count covers both.
      const [second] = playableMatches(await getBracketSnapshot(tx, event.eventId)).filter((m) => m.id !== first.id);
      await playMatch(tx, event.eventId, second.id, higherSeedWins(second));

      const result = await reopenRegistrationDb(tx, event.eventId, { keepTeams: true, discardScores: true });
      expect(result).toEqual({ keptTeams: 4, discardedMatches: 2 });
      const [row] = await tx.select({ status: events.status }).from(events).where(eq(events.id, event.eventId));
      expect(row.status).toBe('pre-bracket');
      expect(await tx.select().from(frame_results).where(inArray(frame_results.bracket_match_id, [first.id, second.id]))).toHaveLength(0);
      const laneRows = await tx.select().from(lanes).where(eq(lanes.event_id, event.eventId));
      expect(laneRows.every((lane) => lane.status === 'idle')).toBe(true);
    });
  });
});

describe('race: fill a bye vs. the first frame of the match it changes', () => {
  const seeded: Array<{ leagueId: string; playerIds: string[] }> = [];
  afterAll(async () => {
    for (const event of seeded) await cleanupLeague(db, event);
  });

  it('never lets both the fill and a frame on the changed match succeed (10x)', async () => {
    const outcomes = { fill: 0, frame: 0 };
    for (let i = 0; i < 10; i++) {
      const event = await seedBracket(db, { teams: 7, laneCount: 4 });
      const late = await newPlayers(db, 2);
      seeded.push({ leagueId: event.leagueId, playerIds: [...event.playerIds, ...late] });
      const [bye] = (await getOpenByesDb(db, event.eventId)).byes;

      // Finish Round 1 so the bye team's next match is Ready.
      for (;;) {
        const roundOne = playableMatches(await getBracketSnapshot(db, event.eventId))
          .filter((m) => m.group_number === 1 && m.round_number === 1);
        if (roundOne.length === 0) break;
        await playMatch(db, event.eventId, roundOne[0].id, higherSeedWins(roundOne[0]));
      }
      const next = (await getBracketSnapshot(db, event.eventId)).matches
        .find((m) => m.group_number === 1 && m.round_number === 2 && m.status === MatchStatus.Ready &&
          [opponentId(m.opponent1), opponentId(m.opponent2)].includes(bye.participantId))!;
      const team1 = await getParticipantPlayers(db, event.eventId, opponentId(next.opponent1)!);
      const team2 = await getParticipantPlayers(db, event.eventId, opponentId(next.opponent2)!);

      const [fill, frame] = await Promise.allSettled([
        fillByeDb(db, event.eventId, { byeMatchId: bye.byeMatchId, playerIds: late, payments: ['cash', 'cash'] }),
        recordFrameScores(db, {
          eventId: event.eventId,
          matchId: next.id,
          frameNumber: 1,
          scorer: 'public',
          scores: [...team1, ...team2].map((id) => ({ event_player_id: id, putts_made: 2 })),
        }),
      ]);
      expect(fill.status === 'fulfilled' && frame.status === 'fulfilled').toBe(false);
      if (fill.status === 'fulfilled') outcomes.fill++;
      if (frame.status === 'fulfilled') outcomes.frame++;
      expectLaneInvariants(await getBracketSnapshot(db, event.eventId));
    }
    expect(outcomes.fill + outcomes.frame).toBe(10);
  });
});
