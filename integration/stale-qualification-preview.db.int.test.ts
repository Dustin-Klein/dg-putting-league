import { eq } from 'drizzle-orm';
import { STALE_PREVIEW_MESSAGE } from '@/lib/constants/event';
import { event_players, events, league_player_settings, teams } from '@/lib/db/schema';
import type { Executor, Tx } from '@/lib/db/tx';
import { previewTeams, startBracketPlay } from '@/lib/services/event/event-service';
import { recordQualificationScoreDb, recordQualificationScoresDb } from '@/lib/services/qualification/qualification-service';
import { teamDraftToPairings, toStartBracketRequest } from '@/lib/utils/team-utils';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { seedEvent } from './db/seed';

const mockAdmin: { tx?: Executor } = {};
jest.mock('@/lib/services/auth', () => ({
  ...jest.requireActual('@/lib/services/auth'),
  authorizeEventAdmin: async () => ({ pg: mockAdmin.tx, user: { id: null } }),
}));

const db = createTestDb();
afterAll(() => closeDb(db));

/** Four players scored 0, 1, 2 and 4 points in a one-frame qualification. */
async function seedQualified(tx: Tx) {
  mockAdmin.tx = tx;
  const { eventId, eventPlayerIds, playerIds } = await seedEvent(tx, { players: 4 });
  const [event] = await tx.update(events)
    .set({ qualification_round_enabled: true, qualification_frame_count: 1 })
    .where(eq(events.id, eventId)).returning();
  await recordQualificationScoresDb(tx, event, 1, eventPlayerIds.map((eventPlayerId, puttsMade) => ({
    eventPlayerId, puttsMade,
  })));
  return { event, eventId, eventPlayerIds, playerIds };
}

/** What the browser posts after previewing, including the JSON round trip. */
async function previewRequest(eventId: string) {
  const request = toStartBracketRequest(JSON.parse(JSON.stringify(await previewTeams(eventId))));
  const { poolAssignments, teamPairings, qualificationRevision } = JSON.parse(JSON.stringify(request)) as typeof request;
  return {
    pools: poolAssignments!.map((assignment) => ({ ...assignment, pool: assignment.pool! })),
    teamPairings,
    options: { qualificationRevision },
  };
}

async function expectNotStarted(tx: Tx, eventId: string) {
  const [event] = await tx.select({ status: events.status }).from(events).where(eq(events.id, eventId));
  expect(event.status).toBe('pre-bracket');
  expect(await tx.select().from(teams).where(eq(teams.event_id, eventId))).toHaveLength(0);
}

describe('starting the bracket from a qualification preview', () => {
  it('refuses a preview from before a score correction, then starts from a regenerated one', async () => {
    await withRollback(db, async (tx) => {
      const { event, eventId, eventPlayerIds } = await seedQualified(tx);
      const stale = await previewRequest(eventId);
      await recordQualificationScoreDb(tx, event, eventPlayerIds[0], 1, 3);

      await expect(startBracketPlay(eventId, stale.pools, stale.teamPairings, stale.options)).rejects.toThrow(STALE_PREVIEW_MESSAGE);
      await expectNotStarted(tx, eventId);

      const fresh = await previewRequest(eventId);
      expect((await startBracketPlay(eventId, fresh.pools, fresh.teamPairings, fresh.options)).status).toBe('bracket');
      const [corrected] = await tx.select().from(event_players).where(eq(event_players.id, eventPlayerIds[0]));
      expect(corrected).toMatchObject({ pfa_score: '4.00', scoring_method: 'qualification', pool: 'A' });
    });
  });

  it('refuses pools with all or some scores missing', async () => {
    await withRollback(db, async (tx) => {
      const { eventId } = await seedQualified(tx);
      const { pools, teamPairings, options } = await previewRequest(eventId);
      const unscored = pools.map(({ eventPlayerId, pool }) => ({ eventPlayerId, pool }));

      for (const supplied of [unscored, [unscored[0], ...pools.slice(1)]]) {
        await expect(startBracketPlay(eventId, supplied, teamPairings, options)).rejects.toThrow(STALE_PREVIEW_MESSAGE);
      }
      await expectNotStarted(tx, eventId);
    });
  });

  it.each([
    { team_size: 2, team_assignment: 'random_pairing' },
    { team_size: 1, team_assignment: 'random_pairing' },
    { team_size: 2, team_assignment: 'random_flat' },
    { team_size: 2, team_assignment: 'manual' },
  ] as const)('rejects missing and same-total stale revisions for $team_assignment size $team_size', async (format) => {
    await withRollback(db, async (tx) => {
      mockAdmin.tx = tx;
      const { eventId, eventPlayerIds: ids } = await seedEvent(tx, { players: 4 });
      const [event] = await tx.update(events)
        .set({ ...format, qualification_round_enabled: true, qualification_frame_count: 2 })
        .where(eq(events.id, eventId)).returning();
      for (const frame of [1, 2]) {
        await recordQualificationScoresDb(tx, event, frame, ids.map((eventPlayerId, index) => ({
          eventPlayerId, puttsMade: index === 0 ? frame : 3 - frame,
        })));
      }
      const request = async () => {
        const preview = await previewTeams(eventId);
        const manual = teamDraftToPairings([ids.slice(0, 2), ids.slice(2)]);
        return toStartBracketRequest(preview, preview.teamAssignment === 'manual' ? manual : preview.teamPairings);
      };
      const start = ({ poolAssignments, teamPairings, qualificationRevision }: Awaited<ReturnType<typeof request>>) =>
        startBracketPlay(eventId, poolAssignments?.map((p) => ({ ...p, pool: p.pool! })), teamPairings, { qualificationRevision });

      const stale = await request();
      await expect(start({ ...stale, qualificationRevision: undefined })).rejects.toThrow(STALE_PREVIEW_MESSAGE);
      await recordQualificationScoreDb(tx, event, ids[0], 1, 2);
      await recordQualificationScoreDb(tx, event, ids[0], 2, 1);
      await expect(start(stale)).rejects.toThrow(STALE_PREVIEW_MESSAGE);
      await expectNotStarted(tx, eventId);
      expect((await start(await request())).status).toBe('bracket');
    });
  });

  it('refuses a flat draw after the saved team assignment changes to manual', async () => {
    await withRollback(db, async (tx) => {
      const { eventId } = await seedQualified(tx);
      await tx.update(events).set({ team_assignment: 'random_flat' }).where(eq(events.id, eventId));
      const { teamPairings, qualificationRevision } = toStartBracketRequest(await previewTeams(eventId));
      await tx.update(events).set({ team_assignment: 'manual' }).where(eq(events.id, eventId));
      await expect(startBracketPlay(eventId, undefined, teamPairings, { qualificationRevision }))
        .rejects.toThrow(STALE_PREVIEW_MESSAGE);
    });
  });

  it('rejects a changed Default Pool at a tied cut', async () => {
    await withRollback(db, async (tx) => {
      const { event, eventId, eventPlayerIds, playerIds } = await seedQualified(tx);
      await recordQualificationScoreDb(tx, event, eventPlayerIds[1], 1, 2);
      const stale = await previewRequest(eventId);
      const moved = stale.pools.find((p) => p.pool === 'B' && p.pfaScore === 2)!;
      await tx.insert(league_player_settings).values({
        league_id: event.league_id, player_id: playerIds[eventPlayerIds.indexOf(moved.eventPlayerId)], default_pool: 'A',
      });
      await expect(startBracketPlay(eventId, stale.pools, stale.teamPairings, stale.options)).rejects.toThrow(STALE_PREVIEW_MESSAGE);
      const fresh = await previewRequest(eventId);
      expect(fresh.pools).toContainEqual({ ...moved, pool: 'A' });
      expect((await startBracketPlay(eventId, fresh.pools, fresh.teamPairings, fresh.options)).status).toBe('bracket');
    });
  });

  it('starts without pools after a correction', async () => {
    await withRollback(db, async (tx) => {
      const { event, eventId, eventPlayerIds } = await seedQualified(tx);
      await previewTeams(eventId);
      await recordQualificationScoreDb(tx, event, eventPlayerIds[0], 1, 3);
      expect((await startBracketPlay(eventId)).status).toBe('bracket');
    });
  });

  it('does not compare scores for an average-based draw', async () => {
    await withRollback(db, async (tx) => {
      mockAdmin.tx = tx;
      const { eventId } = await seedEvent(tx, { players: 4 });
      const { pools, teamPairings } = await previewRequest(eventId);
      const changed = pools.map((assignment) => ({ ...assignment, pfaScore: assignment.pfaScore + 0.25 }));
      expect((await startBracketPlay(eventId, changed, teamPairings)).status).toBe('bracket');
    });
  });
});
