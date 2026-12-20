import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/errors';
import { authorizeEventView, authorizeLeagueAdmin } from '@/lib/services/auth';
import { claimPlayer, reportPlayer, unlinkPlayer } from '@/lib/services/player-claim';
import { removeSitePlayerLink, getSiteAdminDashboard, getSitePlayerClaims } from '@/lib/services/site-admin';
import { createClient } from '@/lib/supabase/server';
import { closeDb, createCountingTestDb, createTestDb } from './db/harness';

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
jest.mock('@/lib/db/client', () => ({ ...jest.requireActual('@/lib/db/client'), _getDb: () => mockCurrentDb }));

const mockDb = createTestDb();
let mockCurrentDb = mockDb;
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
const actor = randomUUID(), a = randomUUID(), b = randomUUID(), c = randomUUID(), player = randomUUID();
const league = randomUUID(), event = randomUUID();
const remove = (id: string) => removeSitePlayerLink(id, { reason: 'account_unavailable' });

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
  await admin`insert into auth.users (id, email) values (${actor}, null), (${a}, ${a + '@example.test'}), (${b}, null), (${c}, ${c + '@example.test'})`;
  await admin`insert into putting_league.site_admins(user_id) values (${actor})`;
  await admin`insert into public.players(id, full_name) values (${player}, 'Player')`;
  await admin`insert into putting_league.leagues(id, name) values (${league}, ${league})`;
  await admin`insert into putting_league.league_admins(league_id, user_id, role) values (${league}, ${b}, 'owner')`;
  await admin`insert into putting_league.events(id, league_id, event_date, lane_count, putt_distance_ft, access_code, status)
    values (${event}, ${league}, '2026-10-08', 2, 20, ${event}, 'created')`;
  await admin`insert into putting_league.event_players(event_id, player_id, putt_distance_ft)
    values (${event}, ${player}, 20)`;
});

beforeEach(async () => {
  await admin`delete from putting_league.player_claims where player_id=${player}`;
  await admin`delete from putting_league.player_claim_reports where player_id=${player}`;
  await admin`delete from putting_league.site_admin_audit where actor_id=${actor}`;
  await admin`update auth.users set deleted_at=null, banned_until=null where id in (${a}, ${c})`;
  await admin`update public.players set email=null where id=${player}`;
});

afterAll(async () => {
  try {
    await admin`delete from putting_league.site_admin_audit where actor_id=${actor}`;
    await admin`delete from putting_league.site_admins where user_id=${actor}`;
    await admin`delete from putting_league.leagues where id=${league}`;
    await admin`delete from auth.users where id in (${actor}, ${a}, ${b}, ${c})`;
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
  expect(listed).toMatchObject({ id: first.id, userId: a, claimedAt: first.claimedAt });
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
  (createClient as jest.Mock).mockResolvedValueOnce(session(b));
  await expect(getSitePlayerClaims()).rejects.toThrow(ForbiddenError);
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
  const first = await link(a);
  await admin`update auth.users set deleted_at=now() where id=${a}`;
  expect((await getSitePlayerClaims()).claims.find(row => row.id === first.id)).toEqual({
    id: first.id, userId: a, player: { ...first.player, nickname: null }, claimedAt: first.claimedAt,
    email: a + '@example.test', accountAvailable: false, emailMatch: 'none_on_file',
  });
  await remove(first.id);
  await link(b);
  expect(await audit()).toHaveLength(1);
});

describe('reports queue', () => {
  const report = async (id: string, note = 'note') => {
    (createClient as jest.Mock).mockResolvedValueOnce(session(id));
    return (await reportPlayer({ playerId: player, note })).report!;
  };
  const unlink = async (id: string, claimId: string) => {
    (createClient as jest.Mock).mockResolvedValueOnce(session(id));
    await unlinkPlayer(claimId);
  };
  const queue = async () => (await getSitePlayerClaims()).reports.filter(row => row.claim.player.id === player);
  const openCount = async () => (await getSiteAdminDashboard()).openPlayerReports;

  it('lists rival reports oldest first beside the current link', async () => {
    const before = await openCount();
    const claim = await link(a);
    const one = await report(c, 'Ask Sam\nor Alex');
    const two = await report(b);
    const { claims } = await getSitePlayerClaims();
    const listed = claims.find(row => row.id === claim.id);
    expect(await queue()).toEqual([
      {
        id: one.id, note: 'Ask Sam\nor Alex', reportedAt: expect.stringMatching(/Z$/), claim: listed,
        reporter: { userId: c, email: c + '@example.test', accountAvailable: true, emailMatch: 'none_on_file' },
      },
      {
        id: two.id, note: 'note', reportedAt: expect.stringMatching(/Z$/), claim: listed,
        reporter: { userId: b, email: null, accountAvailable: true, emailMatch: 'none_on_file' },
      },
    ]);
    expect(await openCount()).toBe(before + 2);
  });

  it('leaves out dismissed reports and reports on unclaimed players, until someone claims again', async () => {
    const before = await openCount();
    const claim = await link(a);
    const open = await report(c);
    await report(b);
    await admin`update putting_league.player_claim_reports set dismissed_at=now() where reporter_id=${b}`;
    expect((await queue()).map(row => row.id)).toEqual([open.id]);
    expect(await openCount()).toBe(before + 1);
    await unlink(a, claim.id);
    expect(await queue()).toEqual([]);
    expect(await openCount()).toBe(before);
    const again = await link(a);
    expect((await queue()).map(row => [row.id, row.claim.id])).toEqual([[open.id, again.id]]);
    expect(await openCount()).toBe(before + 1);
  });

  it.each([
    ['null', null, 'none_on_file', 'none_on_file', 'none_on_file'],
    ['blank', ' \t\n', 'none_on_file', 'none_on_file', 'none_on_file'],
    ["the holder's, with other case and spaces", `  ${a.toUpperCase()}@Example.TEST \n`, 'match', 'mismatch', 'mismatch'],
    ["the reporter's", `${c}@EXAMPLE.test`, 'mismatch', 'match', 'mismatch'],
    ["nobody's", 'player-on-file@example.test', 'mismatch', 'mismatch', 'mismatch'],
  ])('gives only a hint when the player email is %s', async (_, email, holder, reporter, withoutEmail) => {
    await link(a);
    await report(c);
    await report(b);
    await admin`update public.players set email=${email} where id=${player}`;
    // A blank account email counts as none.
    for (const accountEmail of [null, ' ']) {
      await admin`update auth.users set email=${accountEmail} where id=${b}`;
      const response = await getSitePlayerClaims();
      const rows = response.reports.filter(row => row.claim.player.id === player);
      expect(rows.map(row => [row.claim.emailMatch, row.reporter.emailMatch]))
        .toEqual([[holder, reporter], [holder, withoutEmail]]);
      if (email?.trim()) expect(JSON.stringify(response)).not.toContain(email.trim());
      expect(Object.keys(rows[0].claim.player).sort()).toEqual(['full_name', 'id', 'nickname', 'player_number']);
    }
    await admin`update auth.users set email=null where id=${b}`;
  });

  it('keeps unavailable accounts in the queue and marks them', async () => {
    await link(a);
    await report(c);
    await admin`update auth.users set deleted_at=now() where id=${a}`;
    await admin`update auth.users set banned_until=now() + interval '1 day' where id=${c}`;
    expect(await queue()).toMatchObject([{
      reporter: { userId: c, accountAvailable: false }, claim: { userId: a, accountAvailable: false },
    }]);
  });

  it('uses the same number of statements however many reports there are', async () => {
    await link(a);
    const counting = createCountingTestDb();
    const totals: number[] = [];
    try {
      for (const reporter of [null, b, c]) {
        if (reporter) await report(reporter);
        mockCurrentDb = counting.db;
        totals.push((await counting.count(getSitePlayerClaims)).total);
        mockCurrentDb = mockDb;
      }
    } finally {
      mockCurrentDb = mockDb;
      await closeDb(counting.db);
    }
    expect(new Set(totals).size).toBe(1);
  });
});
