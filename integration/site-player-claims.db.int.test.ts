import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/errors';
import { authorizeEventView, authorizeLeagueAdmin } from '@/lib/services/auth';
import { claimPlayer, unlinkPlayer } from '@/lib/services/player-claim';
import { changeSitePlayerClaim, getSiteAdminDashboard, getSitePlayerClaims } from '@/lib/services/site-admin';
import { createClient } from '@/lib/supabase/server';
import { closeDb, createTestDb } from './db/harness';

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
jest.mock('@/lib/db/client', () => ({ ...jest.requireActual('@/lib/db/client'), _getDb: () => mockDb }));

const mockDb = createTestDb();
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
const actor = randomUUID(), a = randomUUID(), b = randomUUID(), player = randomUUID();
const league = randomUUID(), event = randomUUID(), started = randomUUID();
const remove = (id: string) => changeSitePlayerClaim(id, { decision: 'remove', reason: 'account_unavailable' });

function session(id: string) {
  const user = { id, factors: [{ factor_type: 'totp', status: 'verified' }] };
  const claims = { sub: id, aal: 'aal2', amr: ['totp'] };
  return { auth: { getUser: async () => ({ data: { user } }), getClaims: async () => ({ data: { claims } }) } };
}

async function link(id: string) {
  (createClient as jest.Mock).mockResolvedValueOnce(session(id));
  return (await claimPlayer(player)).claim!;
}

beforeAll(async () => {
  (createClient as jest.Mock).mockResolvedValue(session(actor));
  await admin`insert into auth.users (id, email) values (${actor}, null), (${a}, ${a + '@example.test'}), (${b}, null)`;
  await admin`insert into putting_league.site_admins(user_id) values (${actor})`;
  await admin`insert into public.players(id, full_name) values (${player}, 'Player')`;
  await admin`insert into putting_league.leagues(id, name) values (${league}, ${league})`;
  await admin`insert into putting_league.league_admins(league_id, user_id, role) values (${league}, ${b}, 'owner')`;
  await admin`insert into putting_league.events(id, league_id, event_date, lane_count, putt_distance_ft, access_code, status)
    values (${event}, ${league}, '2026-10-08', 2, 20, ${event}, 'created'),
           (${started}, ${league}, '2026-10-01', 2, 20, ${started}, 'bracket')`;
  await admin`insert into putting_league.event_players(event_id, player_id, putt_distance_ft)
    values (${event}, ${player}, 20), (${started}, ${player}, 20)`;
});

beforeEach(async () => {
  await admin`delete from putting_league.player_claims where player_id=${player}`;
  await admin`delete from putting_league.site_admin_audit where actor_id=${actor}`;
  await admin`update auth.users set deleted_at=null where id=${a}`;
});

afterAll(async () => {
  try {
    await admin`delete from putting_league.site_admin_audit where actor_id=${actor}`;
    await admin`delete from putting_league.site_admins where user_id=${actor}`;
    await admin`delete from putting_league.leagues where id=${league}`;
    await admin`delete from auth.users where id in (${actor}, ${a}, ${b})`;
    await admin`delete from public.players where id=${player}`;
  } finally {
    await admin.end();
    await closeDb(mockDb);
  }
});

async function audit() {
  return (await getSiteAdminDashboard()).audit.filter(row => row.actorId === actor);
}

it('frees the player and the account when an admin removes the link', async () => {
  const first = await link(a);
  await expect(link(b)).rejects.toThrow(ConflictError);
  const [listed] = (await getSitePlayerClaims()).claims.filter(row => row.player.id === player);
  expect(listed).toMatchObject({ id: first.id, userId: a, status: 'approved' });
  expect(listed.decidedAt).toEqual(new Date(listed.decidedAt!).toISOString());
  await remove(first.id);
  await expect(remove(first.id)).rejects.toThrow(ConflictError);
  const next = await link(b);
  await expect(remove(first.id)).rejects.toThrow(ConflictError);
  await remove(next.id);
  await link(a);
  expect((await audit()).map(row => [row.action, row.subjectId])).toEqual([
    ['remove_player_link', b], ['remove_player_link', a],
  ]);
});

it.each(['remove', 'unlink'])('serializes admin removal and unlinking with %s first', async first => {
  const { id } = await link(a);
  const unlink = () => {
    (createClient as jest.Mock).mockResolvedValueOnce(session(a));
    return unlinkPlayer(id);
  };
  const removing = first === 'remove';
  const pending: Promise<unknown>[] = [];
  let results: PromiseSettledResult<unknown>[];
  try {
    await admin.begin(async tx => {
      await tx`select pg_advisory_xact_lock(hashtextextended('player-claims', 0))`;
      for (const action of removing ? [() => remove(id), unlink] : [unlink, () => remove(id)]) {
        pending.push(action());
        const deadline = Date.now() + 5000;
        while ((await tx`select distinct pid from pg_locks where locktype = 'advisory' and not granted
          and pg_backend_pid() = any(pg_blocking_pids(pid))`).length < pending.length) {
          if (Date.now() >= deadline) throw new Error('Claim writer did not wait for the claims lock');
        }
      }
    });
  } finally {
    results = await Promise.allSettled(pending);
  }
  expect(results[0].status).toBe('fulfilled');
  expect(results[1]).toMatchObject({ status: 'rejected', reason: expect.any(ConflictError) });
  expect(await admin`select id from putting_league.player_claims where player_id = ${player}`).toHaveLength(0);
  expect(await audit()).toHaveLength(removing ? 1 : 0);
});

it('denies owners and revoked admins, and gives linked players no additional access', async () => {
  const claim = await link(a);
  (createClient as jest.Mock).mockResolvedValueOnce(session(b));
  await expect(remove(claim.id)).rejects.toThrow(ForbiddenError);
  await admin`delete from putting_league.site_admins where user_id=${actor}`;
  try {
    await expect(getSitePlayerClaims()).rejects.toThrow(ForbiddenError);
    await expect(remove(claim.id)).rejects.toThrow(ForbiddenError);
  } finally {
    await admin`insert into putting_league.site_admins(user_id) values (${actor})`;
  }
  (createClient as jest.Mock).mockResolvedValueOnce(session(a)).mockResolvedValueOnce(session(a));
  await expect(authorizeEventView(event)).rejects.toThrow(NotFoundError);
  await expect(authorizeLeagueAdmin(league)).rejects.toThrow(ForbiddenError);
  expect(await audit()).toEqual([]);
  await remove(claim.id);
  expect(await audit()).toMatchObject([{ targetId: player, targetLabel: '#' + claim.player.player_number,
    subjectId: a, reason: 'account_unavailable', changedFields: [] }]);
});

it('lists unavailable accounts and lets an operator replace a stale link', async () => {
  const { pendingPlayerClaims } = await getSiteAdminDashboard();
  const first = await link(a);
  expect((await getSiteAdminDashboard()).pendingPlayerClaims).toBe(pendingPlayerClaims);
  await admin`update auth.users set deleted_at=now() where id=${a}`;
  expect((await getSitePlayerClaims()).claims.find(row => row.id === first.id)).toMatchObject({
    email: a + '@example.test', accountAvailable: false, status: 'approved', requestedAt: first.requestedAt,
    leagues: [{ leagueId: league, name: league, nights: 1, lastNight: '2026-10-01' }],
  });
  await remove(first.id);
  await link(b);
  expect(await audit()).toHaveLength(1);
});
