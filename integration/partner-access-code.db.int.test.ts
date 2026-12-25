/** Who may read the code of an event's main event or second chance, and when. */
import { eq } from 'drizzle-orm';
import { events, league_admins } from '@/lib/db/schema';
import type { Tx } from '@/lib/db/tx';
import { getPartnerAccessCode } from '@/lib/services/bracket/partner-access-code';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { seedEvent, type SeededEvent } from './db/seed';
import { testUsers } from './db/users';

const mockSession: { tx?: Tx; userId?: string } = {};
jest.mock('@/lib/db/client', () => ({
  ...jest.requireActual('@/lib/db/client'),
  _getDb: () => mockSession.tx,
}));
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: mockSession.userId ? { id: mockSession.userId } : null }, error: null }) },
  }),
}));

const db = createTestDb();
const users = testUsers();
afterAll(async () => {
  await users.cleanup();
  await closeDb(db);
});

interface Pair { tx: Tx; main: SeededEvent; child: SeededEvent }

/** A main event and its second chance, both in bracket play, read by an admin of the main event's league. */
async function withPair(fn: (pair: Pair) => Promise<void>, { sameLeague = true } = {}) {
  const admin = await users.create();
  await withRollback(db, async (tx) => {
    mockSession.tx = tx;
    mockSession.userId = admin.id;
    const main = await seedEvent(tx, { players: 0, status: 'bracket' });
    const child = await seedEvent(tx, { players: 0, status: 'bracket', ...(sameLeague && { leagueId: main.leagueId }) });
    await tx.update(events).set({ parent_event_id: main.eventId, link_type: 'second_chance' }).where(eq(events.id, child.eventId));
    await tx.insert(league_admins).values({ league_id: main.leagueId, user_id: admin.id, role: 'admin' });
    await fn({ tx, main, child });
  });
}

describe('partner access code', () => {
  it("gives a league admin the other event's code, from either event", async () => {
    await withPair(async ({ main, child }) => {
      expect(main.accessCode).not.toBe(child.accessCode);
      expect(await getPartnerAccessCode(main.eventId)).toBe(child.accessCode);
      expect(await getPartnerAccessCode(child.eventId)).toBe(main.accessCode);
    });
  });

  it('refuses signed-out visitors and people who do not run the league', async () => {
    const outsider = await users.create();
    await withPair(async ({ tx, main, child }) => {
      const other = await seedEvent(tx, { players: 0, status: 'bracket' });
      await tx.insert(league_admins).values({ league_id: other.leagueId, user_id: outsider.id, role: 'owner' });
      for (const { eventId } of [main, child]) {
        mockSession.userId = outsider.id;
        await expect(getPartnerAccessCode(eventId)).rejects.toMatchObject({ name: 'ForbiddenError' });
        mockSession.userId = undefined;
        await expect(getPartnerAccessCode(eventId)).rejects.toMatchObject({ name: 'UnauthorizedError' });
      }
    });
  });

  it.each(['created', 'pre-bracket', 'completed'] as const)('is null while the partner is %s', async (status) => {
    await withPair(async ({ tx, main, child }) => {
      await tx.update(events).set({ status }).where(eq(events.id, child.eventId));
      expect(await getPartnerAccessCode(main.eventId)).toBeNull();
      expect(await getPartnerAccessCode(child.eventId)).toBe(main.accessCode);
    });
  });

  it('is null across leagues, even for an admin of both', async () => {
    await withPair(async ({ tx, main, child }) => {
      expect(await getPartnerAccessCode(main.eventId)).toBeNull();
      await tx.insert(league_admins).values({ league_id: child.leagueId, user_id: mockSession.userId!, role: 'admin' });
      expect(await getPartnerAccessCode(main.eventId)).toBeNull();
      expect(await getPartnerAccessCode(child.eventId)).toBeNull();
    }, { sameLeague: false });
  });

  it('is null for an event with no second chance, or linked some other way', async () => {
    await withPair(async ({ tx, main, child }) => {
      await tx.update(events).set({ link_type: 'side' }).where(eq(events.id, child.eventId));
      expect(await getPartnerAccessCode(main.eventId)).toBeNull();
      expect(await getPartnerAccessCode(child.eventId)).toBeNull();
    });
  });
});
