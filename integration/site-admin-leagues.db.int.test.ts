import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { _getDb } from '@/lib/db/client';
import { events, players } from '@/lib/db/schema';
import type { Tx } from '@/lib/db/tx';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '@/lib/errors';
import { getLeagueAdminRole, insertLeagueAdmin } from '@/lib/repositories/league-repository.db';
import { deleteSiteAdmin, insertSiteAdmin } from '@/lib/repositories/site-admin-repository.db';
import {
  authorizeEventAdmin, authorizeEventView, authorizeLeagueAdmin, requireLeagueAdmin,
} from '@/lib/services/auth';
import { createEvent, deleteEvent, getEventForViewer, getEventsByLeagueId } from '@/lib/services/event';
import { getPlayerHandicap, getPlayerHandicapsByNumber, setPlayerZone, updateHandicapSettings } from '@/lib/services/handicap';
import {
  addLeagueAdmin, canManageLeague, checkIsLeagueOwner, deleteLeague, getLeagueAdminsForOwner,
  getPublicLeaguePage, getPublicLeagueWithEvents, getPublicLeagues, getUserAdminLeagues, removeLeagueAdmin,
} from '@/lib/services/league';
import { getPlayerProfile } from '@/lib/services/player-statistics';
import { createClient } from '@/lib/supabase/server';
import { DEFAULT_HANDICAP_SETTINGS } from '@/lib/types/handicap';
import { closeDb, createTestDb, withRollback } from './db/harness';
import { seedEvent, seedLeague } from './db/seed';
import { testUsers } from './db/users';

// Exercise real authorization and app_server SQL. Substitute only Auth and the
// connection so all league, event and membership changes roll back together.
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
jest.mock('@/lib/db/client', () => ({ ...jest.requireActual('@/lib/db/client'), _getDb: jest.fn() }));

const db = createTestDb();
const users = testUsers();
let actor: Awaited<ReturnType<typeof users.create>>;
let owner: typeof actor;
let other: typeof actor;
beforeAll(async () => {
  actor = await users.create();
  owner = await users.create();
  other = await users.create();
});
afterAll(async () => {
  await users.cleanup();
  await closeDb(db);
});

function signIn(tx: Tx, aal = 'aal2') {
  (_getDb as jest.Mock).mockReturnValue(tx);
  (createClient as jest.Mock).mockResolvedValue({ auth: {
    getUser: async () => ({ data: { user: {
      id: actor.id, factors: [{ factor_type: 'totp', status: 'verified' }],
    } } }),
    getClaims: async () => ({ data: { claims: { sub: actor.id, aal, amr: ['password', 'totp'] } } }),
  } });
}

it('keeps non-member leagues out of Manage leagues while granting direct access to every phase', async () => {
  await withRollback(db, async tx => {
    signIn(tx);
    await insertSiteAdmin(tx, actor.id);
    const { leagueId } = await seedLeague(tx);
    const empty = await seedLeague(tx);
    const ids: string[] = [];
    for (const status of ['created', 'pre-bracket', 'bracket', 'completed'] as const) {
      const { eventId } = await seedEvent(tx, { leagueId, players: 0, status });
      ids.push(eventId);
      expect((await authorizeEventAdmin(eventId)).event.admin_role).toBeNull();
      for (const scope of ['event', 'bracket', 'qualification', 'lanes'] as const) {
        expect((await authorizeEventView(eventId, scope)).isAdmin).toBe(true);
      }
    }
    await tx.update(events).set({ parent_event_id: ids[2], link_type: 'second_chance' })
      .where(eq(events.id, ids[1]));
    expect(await getUserAdminLeagues()).toEqual([]);
    await expect(canManageLeague(empty.leagueId)).resolves.toBe(true);
    expect((await getEventsByLeagueId(leagueId)).map(row => row.id).sort()).toEqual([...ids].sort());
    expect((await getPublicLeagueWithEvents(leagueId)).event_count).toBe(4);
    expect((await getPublicLeaguePage(leagueId)).viewerIsLeagueAdmin).toBe(false);
    await expect(deleteEvent(ids[2])).rejects.toThrow(ConflictError);
    await expect(getLeagueAdminRole(tx, leagueId, actor.id)).resolves.toBeNull();
    await expect(authorizeLeagueAdmin('invalid')).rejects.toThrow(ForbiddenError);
    await expect(authorizeLeagueAdmin(randomUUID())).rejects.toThrow(NotFoundError);
    await expect(authorizeEventAdmin(randomUUID())).rejects.toThrow(ForbiddenError);
    await expect(authorizeEventView(randomUUID())).rejects.toThrow(NotFoundError);
  });
});

it('lets a verified operator manage events and league admins while preserving ownership', async () => {
  await withRollback(db, async tx => {
    signIn(tx);
    await insertSiteAdmin(tx, actor.id);
    const { leagueId } = await seedLeague(tx);
    await insertLeagueAdmin(tx, leagueId, owner.id, 'owner');
    await expect(requireLeagueAdmin(leagueId)).resolves.toMatchObject({ isAdmin: true, isSiteAdmin: true });
    await expect(canManageLeague(leagueId)).resolves.toBe(true);
    await expect(checkIsLeagueOwner(leagueId)).resolves.toBe(false);
    await expect(removeLeagueAdmin(leagueId, owner.id.toUpperCase())).rejects.toThrow(BadRequestError);
    await expect(addLeagueAdmin(leagueId, actor.email.toUpperCase())).rejects.toThrow(BadRequestError);
    await addLeagueAdmin(leagueId, other.email);
    expect(await getLeagueAdminsForOwner(leagueId)).toHaveLength(2);
    await removeLeagueAdmin(leagueId, other.id);
    expect(await getLeagueAdminsForOwner(leagueId)).toEqual([
      { userId: owner.id, role: 'owner', email: owner.email },
    ]);
    const event = await createEvent({
      league_id: leagueId, event_date: '2030-12-01', location: null, lane_count: 1, putt_distance_ft: 25,
      access_code: randomUUID(), qualification_round_enabled: false, bracket_frame_count: 5, qualification_frame_count: 5,
    });
    await deleteEvent(event.id);
    await deleteLeague(leagueId);
    await expect(canManageLeague(leagueId)).resolves.toBe(false);
  });
});

it('removes private events, payments, codes and handicap notes immediately after revocation', async () => {
  await withRollback(db, async tx => {
    signIn(tx);
    await insertSiteAdmin(tx, actor.id);
    const { leagueId, eventId, accessCode, playerIds } = await seedEvent(tx, { status: 'created', players: 1 });
    const visible = await seedEvent(tx, { status: 'bracket', players: 1 });
    const [player] = await tx.select({ number: players.player_number }).from(players).where(eq(players.id, playerIds[0]));
    await updateHandicapSettings(leagueId, { settings: { ...DEFAULT_HANDICAP_SETTINGS, enabled: true } });
    await setPlayerZone(leagueId, playerIds[0], 2, 'Operator adjustment');
    expect(await getPlayerHandicap(playerIds[0], leagueId)).toMatchObject({ history: [{ note: 'Operator adjustment' }] });
    expect(await getPlayerHandicapsByNumber(player.number)).toMatchObject([{ history: [{ started_by_user: actor.id }] }]);
    expect((await getPlayerProfile(player.number)).ongoingEvents).toMatchObject([{ eventId }]);
    expect((await getPublicLeagues()).some(league => league.id === leagueId)).toBe(true);
    expect(await getEventForViewer(eventId)).toMatchObject({
      viewer_is_admin: true, access_code: accessCode, players: [{ payment_type: 'cash' }],
    });

    await deleteSiteAdmin(tx, actor.id);
    expect(await getUserAdminLeagues()).toEqual([]);
    await expect(getEventForViewer(eventId)).rejects.toThrow(NotFoundError);
    await expect(deleteEvent(eventId)).rejects.toThrow(ForbiddenError);
    await expect(getLeagueAdminsForOwner(leagueId)).rejects.toThrow(ForbiddenError);
    expect((await getPublicLeagues()).some(league => league.id === leagueId)).toBe(false);
    expect((await getPublicLeagueWithEvents(leagueId)).events).toEqual([]);
    expect((await getPlayerProfile(player.number)).ongoingEvents).toEqual([]);
    expect((await getPlayerHandicap(playerIds[0], leagueId)).history[0]).not.toHaveProperty('note');
    const publicEvent = await getEventForViewer(visible.eventId);
    expect(publicEvent).toMatchObject({ viewer_is_admin: false, access_code: null });
    expect(publicEvent.players[0]).not.toHaveProperty('payment_type');
  });
});

it('falls back to actual owner and admin roles without TOTP or after site revocation', async () => {
  await withRollback(db, async tx => {
    await insertSiteAdmin(tx, actor.id);
    const owned = await seedLeague(tx);
    const local = await seedEvent(tx, { status: 'created', players: 0 });
    const foreign = await seedEvent(tx, { status: 'created', players: 0 });
    await insertLeagueAdmin(tx, owned.leagueId, actor.id, 'owner');
    await insertLeagueAdmin(tx, local.leagueId, actor.id, 'admin');
    signIn(tx);
    const leagues = await getUserAdminLeagues();
    expect(leagues).toHaveLength(2);
    expect(leagues).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: owned.leagueId, role: 'owner' }),
      expect.objectContaining({ id: local.leagueId, role: 'admin' }),
    ]));
    expect((await getPublicLeaguePage(owned.leagueId)).viewerIsLeagueAdmin).toBe(true);
    expect((await getPublicLeaguePage(local.leagueId)).viewerIsLeagueAdmin).toBe(true);
    expect((await getPublicLeaguePage(foreign.leagueId)).viewerIsLeagueAdmin).toBe(false);
    for (const aal of ['aal1', 'aal2']) {
      if (aal === 'aal2') await deleteSiteAdmin(tx, actor.id);
      signIn(tx, aal);
      expect(await getUserAdminLeagues()).toHaveLength(2);
      await expect(canManageLeague(owned.leagueId)).resolves.toBe(true);
      await expect(canManageLeague(local.leagueId)).resolves.toBe(false);
      await expect(deleteLeague(local.leagueId)).rejects.toThrow(ForbiddenError);
      await expect(authorizeEventView(local.eventId)).resolves.toMatchObject({ isAdmin: true });
      await expect(authorizeEventView(foreign.eventId)).rejects.toThrow(NotFoundError);
      await expect(authorizeEventAdmin(foreign.eventId)).rejects.toThrow(ForbiddenError);
    }
  });
});
