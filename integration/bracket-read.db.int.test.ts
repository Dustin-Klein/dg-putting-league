import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { GET as getPublicBracketRoute } from '@/app/api/public/event/[eventId]/bracket/route';
import { bracket_match, events } from '@/lib/db/schema';
import type { Tx } from '@/lib/db/tx';
import { bracketExists, getPublicBracket } from '@/lib/services/bracket/bracket-service';
import { completeMatch } from '@/lib/services/scoring/match-completion';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { getBracketSnapshot, seedBracket } from './db/seed';
import { testUsers } from './db/users';

// Anonymous viewer: the real authorizeEventView runs against the test transaction.
const mockDb: { tx?: Tx } = {};
jest.mock('@/lib/db/client', () => ({
  ...jest.requireActual('@/lib/db/client'),
  _getDb: () => mockDb.tx,
}));
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: null }, error: null }) } }),
}));

const db = createTestDb();
const users = testUsers();
afterAll(async () => {
  await users.cleanup();
  await closeDb(db);
});

describe('public bracket reads', () => {
  it('shows a bracket in play with teams keyed by participant', async () => {
    await withRollback(db, async (tx) => {
      mockDb.tx = tx;
      const event = await seedBracket(tx, { teams: 4, laneCount: 2 });

      const result = await getPublicBracket(event.eventId);

      expect(result.eventStatus).toBe('bracket');
      expect(result.bracket.matches.length).toBeGreaterThan(0);
      expect(result.teams).toHaveLength(4);
      for (const participant of result.bracket.participants) {
        expect(result.participantTeamMap[Number(participant.id)]).toBeDefined();
      }
      expect(JSON.stringify(result)).not.toMatch(/payment_type|email|access_code/);
      await expect(bracketExists(event.eventId)).resolves.toBe(true);
    });
  });

  it('omits admin override metadata from the public bracket response while keeping the score', async () => {
    const admin = await users.create();
    await withRollback(db, async (tx) => {
      mockDb.tx = tx;
      const event = await seedBracket(tx, { teams: 4, laneCount: 2 });
      const snapshot = await getBracketSnapshot(tx, event.eventId);
      const match = snapshot.matches.find((m) => m.group_number === 1 && m.round_number === 1)!;

      await completeMatch(
        tx,
        event.eventId,
        match.id,
        { team1Score: 21, team2Score: 15 },
        { scoreOverrideBy: admin.id }
      );

      const [stored] = await tx.select().from(bracket_match).where(eq(bracket_match.id, match.id));
      expect(stored.score_override_by).toBe(admin.id);
      expect(stored.score_override_reason).toBe('final score entered');

      const response = await getPublicBracketRoute(
        new NextRequest(`http://localhost/api/public/event/${event.eventId}/bracket`),
        { params: Promise.resolve({ eventId: event.eventId }) }
      );
      expect(response.status).toBe(200);

      const rawJson = await response.text();
      expect(rawJson).not.toContain('score_override_by');
      expect(rawJson).not.toContain('score_override_reason');
      expect(rawJson).not.toContain(admin.id);

      const body = JSON.parse(rawJson) as Awaited<ReturnType<typeof getPublicBracket>>;
      const publicMatch = body.bracket.matches.find((m) => Number(m.id) === match.id) as
        | (Record<string, unknown> & {
            opponent1?: { score?: number; result?: string };
            opponent2?: { score?: number; result?: string };
          })
        | undefined;
      expect(publicMatch).toBeDefined();
      expect(publicMatch?.opponent1).toMatchObject({ score: 21, result: 'win' });
      expect(publicMatch?.opponent2).toMatchObject({ score: 15, result: 'loss' });
      expect(publicMatch?.score_override_1).toBe(21);
      expect(publicMatch?.score_override_2).toBe(15);
      expect(publicMatch).not.toHaveProperty('score_override_by');
      expect(publicMatch).not.toHaveProperty('score_override_reason');
    });
  });

  it('hides the bracket from anonymous viewers before bracket play', async () => {
    await withRollback(db, async (tx) => {
      mockDb.tx = tx;
      const event = await seedBracket(tx, { teams: 4 });
      await tx.update(events).set({ status: 'pre-bracket' }).where(eq(events.id, event.eventId));

      await expect(getPublicBracket(event.eventId)).rejects.toMatchObject({ name: 'NotFoundError' });
      await expect(bracketExists(event.eventId)).rejects.toMatchObject({ name: 'NotFoundError' });
    });
  });
});
