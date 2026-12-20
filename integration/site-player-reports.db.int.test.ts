import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { ConflictError, ForbiddenError } from '@/lib/errors';
import { claimPlayer, getMyPlayerState, reportPlayer, unlinkPlayer } from '@/lib/services/player-claim';
import { getSitePlayerClaims, resolveSitePlayerReport } from '@/lib/services/site-admin';
import { createClient } from '@/lib/supabase/server';
import { closeDb, createTestDb } from './db/harness';

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
jest.mock('@/lib/db/client', () => ({ ...jest.requireActual('@/lib/db/client'), _getDb: () => mockDb }));

const mockDb = createTestDb();
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
const actor = randomUUID(), holder = randomUUID(), reporter = randomUUID(), rival = randomUUID();
const accounts = [actor, holder, reporter, rival];
const player = randomUUID(), elsewhere = randomUUID(), league = randomUUID();
let claimId: string, reportId: string, label: string;

function session(id: string, signedIn: { aal?: string; amr?: string[] } = {}) {
  const user = { id, factors: [{ factor_type: 'totp', status: 'verified' }] };
  const claims = { sub: id, aal: 'aal2', amr: ['totp'], ...signedIn };
  return { auth: { getUser: async () => ({ data: { user } }), getClaims: async () => ({ data: { claims } }) } };
}
/** Everyone else is the site admin, the default session. */
function as<T>(id: string, action: () => Promise<T>, signedIn?: Parameters<typeof session>[1]) {
  (createClient as jest.Mock).mockResolvedValueOnce(session(id, signedIn));
  return action();
}
const claim = async (id: string, playerId = player) => (await as(id, () => claimPlayer(playerId))).claim!;
const unlink = (id = holder, claimed = claimId) => as(id, () => unlinkPlayer(claimed));
const report = async (id: string) => (await as(id, () => reportPlayer({ playerId: player, note: 'note' }))).report!;
const move = () => resolveSitePlayerReport(reportId, { decision: 'move', claimId, reason: 'evidence' });
const dismiss = () => resolveSitePlayerReport(reportId, { decision: 'dismiss', claimId, reason: 'holder_confirmed' });

const links = () => admin`select user_id, player_id from putting_league.player_claims
  where user_id in ${admin(accounts)} order by user_id`;
const reports = () => admin`select id, reporter_id, dismissed_at is not null as dismissed
  from putting_league.player_claim_reports where reporter_id in ${admin(accounts)} order by reported_at`;
const audit = () => admin`select action, reason, subject_id, target_id, target_label, changed_fields
  from putting_league.site_admin_audit where actor_id = ${actor} order by id`;
const stored = async () => ({ links: [...await links()], reports: [...await reports()], audit: [...await audit()] });

const HELD = () => ({ user_id: holder, player_id: player });
const MOVED = () => ({ user_id: reporter, player_id: player });
const OPEN = () => ({ id: reportId, reporter_id: reporter, dismissed: false });
const entry = (action: string, reason: string, subject_id: string) =>
  ({ action, reason, subject_id, target_id: player, target_label: label, changed_fields: [] });
const MOVE_AUDIT = () => [
  entry('remove_player_link', 'moved', holder), entry('assign_player_link', 'evidence', reporter),
];

beforeAll(async () => {
  (createClient as jest.Mock).mockResolvedValue(session(actor));
  await admin`insert into auth.users (id) values (${actor})`;
  await admin`insert into public.players (id, full_name) values (${player}, 'Player'), (${elsewhere}, 'Elsewhere')`;
  await admin`insert into putting_league.leagues (id, name) values (${league}, ${league})`;
});

beforeEach(async () => {
  await admin`delete from auth.users where id in ${admin([holder, reporter, rival])}`;
  await admin`delete from putting_league.player_claims where user_id = ${actor}`;
  await admin`delete from putting_league.player_claim_reports where reporter_id = ${actor}`;
  await admin`delete from putting_league.site_admin_audit where actor_id = ${actor}`;
  await admin`insert into auth.users (id) values (${holder}), (${reporter}), (${rival})`;
  await admin`insert into putting_league.site_admins (user_id) values (${actor}) on conflict do nothing`;
  const held = await claim(holder);
  claimId = held.id;
  label = '#' + held.player.player_number;
  reportId = (await report(reporter)).id;
});

afterAll(async () => {
  try {
    await admin`delete from putting_league.site_admin_audit where actor_id = ${actor}`;
    await admin`delete from putting_league.site_admins where user_id = ${actor}`;
    await admin`delete from putting_league.leagues where id = ${league}`;
    await admin`delete from auth.users where id in ${admin(accounts)}`;
    await admin`delete from public.players where id in (${player}, ${elsewhere})`;
  } finally {
    await admin.end();
    await closeDb(mockDb);
  }
});

it('moves the link to the reporter and records both accounts', async () => {
  expect(await move()).toEqual({ success: true });
  expect(await stored()).toEqual({ links: [MOVED()], reports: [], audit: MOVE_AUDIT() });
  expect(await as(reporter, () => getMyPlayerState(player))).toMatchObject({ claim: { player: { id: player } }, report: null });
  expect(await as(holder, () => getMyPlayerState(player))).toEqual({ claim: null, claimed: true, report: null });
});

it('dismisses a report once and keeps the link', async () => {
  await dismiss();
  const after = {
    links: [HELD()], reports: [{ ...OPEN(), dismissed: true }],
    audit: [entry('dismiss_player_report', 'holder_confirmed', reporter)],
  };
  expect(await stored()).toEqual(after);
  await expect(dismiss()).rejects.toThrow(ConflictError);
  await expect(move()).rejects.toThrow(ConflictError);
  expect(await stored()).toEqual(after);
});

it('keeps rival reports open against the new holder', async () => {
  const other = await report(rival);
  await move();
  const { reports: queue } = await getSitePlayerClaims();
  expect(queue.filter(row => row.claim.player.id === player)).toMatchObject([
    { id: other.id, reporter: { userId: rival }, claim: { userId: reporter } },
  ]);
});

it.each([['re-claimed by the same account', () => holder], ['claimed by another account', () => rival]])(
  'refuses a stale decision after the player was %s', async (_, next) => {
    await unlink();
    await expect(move()).rejects.toThrow(ConflictError);
    await expect(dismiss()).rejects.toThrow(ConflictError);
    await claim(next());
    await expect(move()).rejects.toThrow(ConflictError);
    await expect(dismiss()).rejects.toThrow(ConflictError);
    expect(await stored()).toEqual({ links: [{ user_id: next(), player_id: player }], reports: [OPEN()], audit: [] });
  });

it('refuses a report that was replaced by a newer one', async () => {
  await admin`update putting_league.player_claim_reports set dismissed_at = now() where id = ${reportId}`;
  const newer = await report(reporter);
  await expect(move()).rejects.toThrow(ConflictError);
  await expect(dismiss()).rejects.toThrow(ConflictError);
  expect(await stored()).toEqual({ links: [HELD()], reports: [{ ...OPEN(), id: newer.id }], audit: [] });
});

it.each(['deleted_at', 'banned_until'])('does not move to an account with %s set, but dismisses its report', async column => {
  await admin`update auth.users set ${admin(column)} = now() + interval '1 day' where id = ${reporter}`;
  await expect(move()).rejects.toThrow(ConflictError);
  expect(await stored()).toEqual({ links: [HELD()], reports: [OPEN()], audit: [] });
  await dismiss();
  expect((await reports())[0].dismissed).toBe(true);
});

it.each(['deleted_at', 'banned_until'])('moves away from a holder with %s set', async column => {
  await admin`update auth.users set ${admin(column)} = now() + interval '1 day' where id = ${holder}`;
  await move();
  expect(await stored()).toEqual({ links: [MOVED()], reports: [], audit: MOVE_AUDIT() });
});

it('lets a site admin resolve their own report, audited like any other', async () => {
  const own = await report(actor);
  await resolveSitePlayerReport(own.id, { decision: 'move', claimId, reason: 'confirmed_in_person' });
  expect(await stored()).toEqual({
    links: [{ user_id: actor, player_id: player }], reports: [OPEN()],
    audit: [entry('remove_player_link', 'moved', holder), entry('assign_player_link', 'confirmed_in_person', actor)],
  });
});

it('rolls back the whole move when an audit row cannot be written', async () => {
  // The database refuses this reason on the second audit row, after every other write.
  await expect(resolveSitePlayerReport(reportId, { decision: 'move', claimId, reason: 'misuse' as never }))
    .rejects.toMatchObject({ cause: { code: '23514', constraint_name: 'site_admin_audit_valid' } });
  expect(await stored()).toEqual({ links: [HELD()], reports: [OPEN()], audit: [] });
});

it('refuses league owners, sessions without TOTP and revoked admins', async () => {
  await admin`insert into putting_league.league_admins (league_id, user_id, role) values (${league}, ${rival}, 'owner')`;
  for (const action of [move, dismiss]) {
    await expect(as(rival, action)).rejects.toThrow(ForbiddenError);
    await expect(as(actor, action, { aal: 'aal1' })).rejects.toThrow(ForbiddenError);
    await expect(as(actor, action, { amr: ['password', 'mfa/phone'] })).rejects.toThrow(ForbiddenError);
  }
  expect(await stored()).toEqual({ links: [HELD()], reports: [OPEN()], audit: [] });
  await admin`delete from putting_league.site_admins where user_id = ${actor}`;
  for (const action of [move, dismiss]) await expect(action()).rejects.toThrow(ForbiddenError);
  expect(await stored()).toEqual({ links: [HELD()], reports: [OPEN()], audit: [] });
});

/** Waits until `count` sessions wait for `sql`'s transaction, directly or behind each other. */
async function waitUntilBlocked(sql: postgres.TransactionSql, count: number) {
  const deadline = Date.now() + 5000;
  while ((await sql`with recursive waiting(pid) as (
      select pg_backend_pid()
      union select l.pid from pg_locks l join waiting w on w.pid = any(pg_blocking_pids(l.pid)) where not l.granted
    ) select pid from waiting`).length <= count) {
    if (Date.now() >= deadline) throw new Error('No lock wait was observed');
  }
}

describe('racing decisions and claims', () => {
  /** Queues both behind the claims lock, in order, and returns their results. */
  async function race(...actions: (() => Promise<unknown>)[]) {
    const pending: Promise<unknown>[] = [];
    await admin.begin(async tx => {
      await tx`select pg_advisory_xact_lock(hashtextextended('player-claims', 0))`;
      for (const action of actions) {
        pending.push(action());
        pending.at(-1)!.catch(() => {});
        await waitUntilBlocked(tx, pending.length);
      }
    });
    const [first, second] = await Promise.allSettled(pending);
    expect(first.status).toBe('fulfilled');
    expect(second).toMatchObject({ status: 'rejected', reason: expect.any(ConflictError) });
  }
  const claimElsewhere = () => claim(reporter, elsewhere);
  const moved = () => ({ links: [MOVED()], reports: [], audit: MOVE_AUDIT() });

  it('moves once when sent twice', async () => {
    await race(move, move);
    expect(await stored()).toEqual(moved());
  });

  it('refuses a move that comes after a dismissal', async () => {
    await race(dismiss, move);
    expect(await stored()).toMatchObject({ links: [HELD()], reports: [{ dismissed: true }], audit: [{ action: 'dismiss_player_report' }] });
  });

  it.each([['the holder unlinks', () => unlink()], ['the reporter claims another player', claimElsewhere]])(
    'completes a move that comes before %s', async (_, action) => {
      await race(move, action);
      expect(await stored()).toEqual(moved());
    });

  it('refuses a move that comes after the holder unlinked', async () => {
    await race(unlink, move);
    expect(await stored()).toEqual({ links: [], reports: [OPEN()], audit: [] });
  });

  it('refuses a move that comes after the reporter claimed another player', async () => {
    await race(claimElsewhere, move);
    const { links: current, ...rest } = await stored();
    expect(current).toHaveLength(2);
    expect(current).toEqual(expect.arrayContaining([HELD(), { user_id: reporter, player_id: elsewhere }]));
    expect(rest).toEqual({ reports: [], audit: [] });
  });
});

describe('account hard deletion during a move', () => {
  const deleteAccount = (sql: postgres.Sql | postgres.TransactionSql, id: string) => sql`delete from auth.users where id = ${id}`;
  const start = () => {
    const moving = move();
    moving.catch(() => {});
    return moving;
  };

  it.each([
    // The deletion itself removes the link or the report; the refused move changes nothing else.
    ['holder', holder, () => ({ links: [], reports: [OPEN()], audit: [] })],
    ['reporter', reporter, () => ({ links: [HELD()], reports: [], audit: [] })],
  ])('refuses the move when the %s was deleted first', async (_, id, after) => {
    let moving: Promise<unknown> | undefined;
    await admin.begin(async tx => {
      await deleteAccount(tx, id);
      moving = start();
      await waitUntilBlocked(tx, 1);
    });
    await expect(moving).rejects.toThrow(ConflictError);
    expect(await stored()).toEqual(after());
  });

  // The deletion holds the account row, but has not reached the link or the report yet.
  it('refuses the move without deadlock while deletion of the reporter is under way', async () => {
    let moving: Promise<unknown> | undefined;
    await admin.begin(async tx => {
      await tx`select 1 from auth.users where id = ${reporter} for update`;
      moving = start();
      await waitUntilBlocked(tx, 1);
      await deleteAccount(tx, reporter);
    });
    await expect(moving).rejects.toThrow(ConflictError);
    expect(await stored()).toEqual({ links: [HELD()], reports: [], audit: [] });
  });

  it('completes the move while deletion of the holder is under way, since it never needs that account', async () => {
    await admin.begin(async tx => {
      await tx`select 1 from auth.users where id = ${holder} for update`;
      await move();
      await deleteAccount(tx, holder);
    });
    expect(await stored()).toEqual({ links: [MOVED()], reports: [], audit: MOVE_AUDIT() });
  });

  it.each([
    ['holder', holder, () => [MOVED()]],
    ['reporter', reporter, () => []],
  ])('completes the move, then the deletion, when the %s is deleted after the move started', async (_, id, after) => {
    let moving: Promise<unknown> | undefined;
    let deleting: Promise<unknown> | undefined;
    await admin.begin(async tx => {
      // Holds the move at the report row, after it has moved the link.
      await tx`select 1 from putting_league.player_claim_reports where id = ${reportId} for update`;
      moving = start();
      await waitUntilBlocked(tx, 1);
      deleting = deleteAccount(admin, id).execute();
      deleting.catch(() => {});
      await waitUntilBlocked(tx, 2);
    });
    await expect(moving).resolves.toEqual({ success: true });
    await deleting;
    expect(await admin`select 1 from auth.users where id = ${id}`).toHaveLength(0);
    expect(await stored()).toEqual({ links: after(), reports: [], audit: MOVE_AUDIT() });
  });
});
