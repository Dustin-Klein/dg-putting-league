import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/errors';
import { authorizeEventView, authorizeLeagueAdmin } from '@/lib/services/auth';
import { cancelPlayerClaim, requestPlayerClaim } from '@/lib/services/player-claim';
import { changeSitePlayerClaim, getSiteAdminDashboard, getSitePlayerClaims } from '@/lib/services/site-admin';
import { createClient } from '@/lib/supabase/server';
import { closeDb, createTestDb } from './db/harness';

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
jest.mock('@/lib/db/client', () => ({ ...jest.requireActual('@/lib/db/client'), _getDb: () => mockDb }));

const mockDb = createTestDb();
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
const actor = randomUUID(), a = randomUUID(), b = randomUUID(), player = randomUUID();
const league = randomUUID(), event = randomUUID(), started = randomUUID();
const approve = (id: string) => changeSitePlayerClaim(id, { decision: 'approve', reason: 'confirmed_by_contact' });
const remove = (id: string) => changeSitePlayerClaim(id, { decision: 'remove', reason: 'account_unavailable' });

function session(id: string) {
  const user = { id, factors: [{ factor_type: 'totp', status: 'verified' }] };
  const claims = { sub: id, aal: 'aal2', amr: ['totp'] };
  return { auth: { getUser: async () => ({ data: { user } }), getClaims: async () => ({ data: { claims } }) } };
}

function request(id: string) {
  (createClient as jest.Mock).mockResolvedValueOnce(session(id));
  return requestPlayerClaim(player);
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

it('serializes rival approvals and frees both sides on removal', async () => {
  const first = await request(a), second = await request(b);
  const results = await Promise.allSettled([approve(first.id), approve(second.id)]);
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.find(r => r.status === 'rejected')?.reason).toEqual(
    new ConflictError('This player is already linked to another account. Remove that link first.'));
  const rows = (await getSitePlayerClaims()).claims.filter(row => row.player.id === player);
  expect(rows.map(row => row.status)).toEqual(['pending', 'approved']);
  const [pending, linked] = rows;
  expect(linked.decidedAt).toEqual(new Date(linked.decidedAt!).toISOString());
  await expect(approve(linked.id)).rejects.toThrow(ConflictError);
  await expect(remove(pending.id)).rejects.toThrow(ConflictError);
  await remove(linked.id);
  await expect(remove(linked.id)).rejects.toThrow(ConflictError);
  await approve(pending.id);
  const fresh = await request(linked.userId);
  await changeSitePlayerClaim(fresh.id, { decision: 'reject', reason: 'already_linked' });
  expect((await audit()).map(row => row.action)).toEqual([
    'reject_player_claim', 'approve_player_claim', 'remove_player_link', 'approve_player_claim',
  ]);
});

it.each(['approve', 'cancel'])('serializes approval and cancellation with %s first', async first => {
  const { id } = await request(a);
  const cancel = () => {
    (createClient as jest.Mock).mockResolvedValueOnce(session(a));
    return cancelPlayerClaim(id);
  };
  const approving = first === 'approve';
  const actions = approving ? [() => approve(id), cancel] : [cancel, () => approve(id)];
  const pending: Promise<unknown>[] = [];
  let results: PromiseSettledResult<unknown>[];
  try {
    await admin.begin(async tx => {
      await tx`select id from putting_league.player_claims where id = ${id} for update`;
      let [{ pid }] = await tx`select pg_backend_pid() as pid`;
      for (const action of actions) {
        pending.push(action());
        // The second writer queues behind the first writer's tuple lock.
        const deadline = Date.now() + 5000;
        while (true) {
          const [waiter] = await tx`select distinct pid from pg_locks
            where not granted and ${pid} = any(pg_blocking_pids(pid))`;
          if (waiter) {
            pid = waiter.pid;
            break;
          }
          if (Date.now() >= deadline) throw new Error('Claim writer did not block');
        }
      }
    });
  } finally {
    results = await Promise.allSettled(pending);
  }
  expect(results[0].status).toBe('fulfilled');
  expect(results[1]).toMatchObject({ status: 'rejected', reason: expect.any(ConflictError) });
  const rows = await admin`select status from putting_league.player_claims where id = ${id}`;
  expect([...rows]).toEqual(approving ? [{ status: 'approved' }] : []);
  expect(await audit()).toHaveLength(approving ? 1 : 0);
});

it('denies owners and revoked admins, and gives linked players no additional access', async () => {
  const claim = await request(a);
  (createClient as jest.Mock).mockResolvedValueOnce(session(b));
  await expect(approve(claim.id)).rejects.toThrow(ForbiddenError);
  await admin`delete from putting_league.site_admins where user_id=${actor}`;
  try {
    await expect(getSitePlayerClaims()).rejects.toThrow(ForbiddenError);
    await expect(approve(claim.id)).rejects.toThrow(ForbiddenError);
  } finally {
    await admin`insert into putting_league.site_admins(user_id) values (${actor})`;
  }
  await approve(claim.id);
  (createClient as jest.Mock).mockResolvedValueOnce(session(a)).mockResolvedValueOnce(session(a));
  await expect(authorizeEventView(event)).rejects.toThrow(NotFoundError);
  await expect(authorizeLeagueAdmin(league)).rejects.toThrow(ForbiddenError);
  expect(await audit()).toMatchObject([{ targetId: player, targetLabel: '#' + claim.player.player_number,
    subjectId: a, reason: 'confirmed_by_contact', changedFields: [] }]);
});

it('lists unavailable accounts, blocks approval and lets an operator replace a stale link', async () => {
  const { pendingPlayerClaims } = await getSiteAdminDashboard();
  const first = await request(a), second = await request(b);
  expect((await getSiteAdminDashboard()).pendingPlayerClaims).toBe(pendingPlayerClaims + 2);
  await admin`update auth.users set deleted_at=now() where id=${a}`;
  await expect(approve(first.id)).rejects.toThrow(ConflictError);
  await admin`update auth.users set deleted_at=null where id=${a}`;
  await approve(first.id);
  await admin`update auth.users set deleted_at=now() where id=${a}`;
  expect((await getSitePlayerClaims()).claims.find(row => row.id === first.id)).toMatchObject({
    email: a + '@example.test', accountAvailable: false, status: 'approved', requestedAt: first.requestedAt,
    leagues: [{ leagueId: league, name: league, nights: 1, lastNight: '2026-10-01' }],
  });
  await remove(first.id);
  await approve(second.id);
  expect(await audit()).toHaveLength(3);
});
