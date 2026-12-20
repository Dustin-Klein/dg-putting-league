import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import postgres from 'postgres';
import { ConflictError, handleError, InternalError, NotFoundError } from '@/lib/errors';
import { upsertReport } from '@/lib/repositories/player-claim-repository.db';
import { authorizeAuthenticated } from '@/lib/services/auth';
import { claimPlayer, getMyPlayerState, reportPlayer, unlinkPlayer } from '@/lib/services/player-claim';
import { closeDb, createTestDb } from './db/harness';

jest.mock('@/lib/services/auth', () => ({ authorizeAuthenticated: jest.fn() }));

const db = createTestDb();
const admin = postgres(
  process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
);
const holder = randomUUID(), holder2 = randomUUID(), reporter = randomUUID();
const first = randomUUID(), second = randomUUID(), free = randomUUID();
const accounts = [holder, holder2, reporter];

/** The service reads the account synchronously, so concurrent calls keep their own. */
function as<T>(id: string, action: () => Promise<T>) {
  (authorizeAuthenticated as jest.Mock).mockResolvedValueOnce({ pg: db, user: { id } });
  return action();
}
const claim = (id: string, playerId: string) => as(id, () => claimPlayer(playerId));
const report = (playerId: string, note = 'note', id = reporter) => as(id, () => reportPlayer({ playerId, note }));
const state = (playerId: string, id = reporter) => as(id, () => getMyPlayerState(playerId));
const unlink = (id: string, claimId: string) => as(id, () => unlinkPlayer(claimId));

const links = (id = reporter) => admin`select player_id from putting_league.player_claims where user_id = ${id}`;
const reports = (id = reporter) => admin`select id, player_id, note, reported_at, dismissed_at
  from putting_league.player_claim_reports where reporter_id = ${id}`;
const dismiss = () => admin`update putting_league.player_claim_reports set dismissed_at = now()
  where reporter_id = ${reporter}`;

beforeAll(async () => {
  await admin`insert into public.players (id, full_name)
    values (${first}, 'First'), (${second}, 'Second'), (${free}, 'Free')`;
});

let firstClaim: string;
beforeEach(async () => {
  await admin`delete from auth.users where id in ${admin(accounts)}`;
  await admin`insert into auth.users ${admin(accounts.map(id => ({ id, email: `${id}@example.test` })))}`;
  firstClaim = (await claim(holder, first)).claim!.id;
  await claim(holder2, second);
});

afterAll(async () => {
  try {
    await admin`delete from auth.users where id in ${admin(accounts)}`;
    await admin`delete from public.players where id in (${first}, ${second}, ${free})`;
  } finally {
    await admin.end();
    await closeDb(db);
  }
});

it('stores a report and returns it without the note or any holder data', async () => {
  const reported = await report(first.toUpperCase(), 'Ask Sam\nor Alex');
  expect(reported).toEqual({
    claim: null, claimed: true,
    report: {
      id: expect.any(String), status: 'open',
      player: { id: first, full_name: 'First', player_number: expect.any(Number) },
    },
  });
  expect(await state(first)).toEqual(reported);
  expect(await state(second)).toEqual(reported);
  expect(await state(free)).toEqual({ ...reported, claimed: false });
  expect((await reports())[0]).toMatchObject({ player_id: first, note: 'Ask Sam\nor Alex', dismissed_at: null });
  expect((await state(first, holder)).report).toBeNull();
});

it('refuses reports by the holder, by an account linked elsewhere, and on unclaimed or unknown players', async () => {
  await expect(report(first, 'note', holder)).rejects.toThrow(ConflictError);
  await expect(report(second, 'note', holder)).rejects.toThrow(ConflictError);
  await expect(report(free)).rejects.toThrow(ConflictError);
  await expect(report(randomUUID())).rejects.toThrow(NotFoundError);
  expect([...await reports(), ...await reports(holder)]).toEqual([]);
});

it('keeps the first note while a report on the same player is open', async () => {
  const [a, b] = await Promise.all([report(first, 'one'), report(first, 'two')]);
  expect(a).toEqual(b);
  const [stored] = await reports();
  expect(await report(first, 'three')).toEqual(a);
  expect([...await reports()]).toEqual([stored]);
});

it('replaces a report on another player and a dismissed one under a new id', async () => {
  const one = (await report(first, 'one')).report!;
  const [before] = await reports();
  const two = (await report(second, 'two')).report!;
  expect(two).toMatchObject({ status: 'open', player: { id: second } });
  await dismiss();
  expect((await state(second)).report).toEqual({ ...two, status: 'dismissed' });
  const three = (await report(second, 'three')).report!;
  expect(three).toEqual({ ...two, id: expect.any(String) });
  expect(new Set([one.id, two.id, three.id]).size).toBe(3);
  const rows = await reports();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ id: three.id, player_id: second, note: 'three', dismissed_at: null });
  expect(rows[0].reported_at > before.reported_at).toBe(true);
});

it('keeps the report when the holder unlinks, and after anyone else claims', async () => {
  const { report: open } = await report(first);
  await unlink(holder, firstClaim);
  expect(await state(first)).toEqual({ claim: null, claimed: false, report: open });
  await expect(report(first)).rejects.toThrow(ConflictError);
  await claim(holder, first);
  expect(await state(first)).toEqual({ claim: null, claimed: true, report: open });
});

it.each([['another player', free], ['the reported player', first]])('claiming %s deletes the report', async (_, playerId) => {
  await report(first);
  if (playerId === first) await unlink(holder, firstClaim);
  expect(await claim(reporter, playerId)).toMatchObject({ claim: { player: { id: playerId } }, claimed: true, report: null });
  expect(await reports()).toHaveLength(0);
});

it('keeps the report when a claim is refused', async () => {
  const { report: open } = await report(first);
  await expect(claim(reporter, second)).rejects.toThrow(ConflictError);
  expect((await state(first)).report).toEqual(open);
});

it('never leaves both a link and a report when one account claims and reports at once', async () => {
  for (const order of [0, 1]) {
    const actions = [() => claim(reporter, free), () => report(first)];
    if (order) actions.reverse();
    const results = await Promise.allSettled(actions.map(action => action()));
    for (const result of results) {
      if (result.status === 'rejected') expect(result.reason).toBeInstanceOf(ConflictError);
    }
    expect(await links()).toHaveLength(1);
    expect(await reports()).toHaveLength(0);
    await admin`delete from putting_league.player_claims where user_id = ${reporter}`;
  }
});

describe('hard deletion of the reporter meanwhile', () => {
  const writes = {
    'a first report': { prepare: async () => {}, write: () => report(first) },
    'a replacement': { prepare: async () => { await report(first); }, write: () => report(second) },
    'a claim': { prepare: async () => { await report(first); }, write: () => claim(reporter, free) },
  };
  const cases = Object.entries(writes);

  async function waitUntilBlocked(sql: postgres.Sql | postgres.TransactionSql, count = 1) {
    const deadline = Date.now() + 5000;
    // Follows the queue, since a second waiter can be blocked by the first one.
    while ((await sql`with recursive waiting(pid) as (
        select pg_backend_pid()
        union select l.pid from pg_locks l join waiting w on w.pid = any(pg_blocking_pids(l.pid)) where not l.granted
      ) select pid from waiting`).length <= count) {
      if (Date.now() >= deadline) throw new Error('No lock wait was observed');
    }
  }

  async function expectNothingLeft() {
    expect(await admin`select 1 from auth.users where id = ${reporter}`).toHaveLength(0);
    expect([...await links(), ...await reports()]).toEqual([]);
  }

  it.each(cases)('refuses %s that waits for the deletion', async (_, { prepare, write }) => {
    await prepare();
    let writing: Promise<unknown> | undefined;
    await admin.begin(async tx => {
      await tx`delete from auth.users where id = ${reporter}`;
      writing = write();
      writing.catch(() => {});
      await waitUntilBlocked(tx);
    });
    await expect(writing).rejects.toThrow(ConflictError);
    await expectNothingLeft();
  });

  // The deletion holds the account row but has not reached the report yet.
  it.each(cases)('does not deadlock with %s before the deletion cascades', async (name, { prepare, write }) => {
    await prepare();
    let writing: Promise<unknown> | undefined;
    await admin.begin(async tx => {
      await tx`select 1 from auth.users where id = ${reporter} for update`;
      writing = write();
      writing.catch(() => {});
      // A replacement never needs the account row, so it finishes first.
      if (name === 'a replacement') await writing;
      else await waitUntilBlocked(tx);
      await tx`delete from auth.users where id = ${reporter}`;
    });
    if (name === 'a replacement') await writing;
    else await expect(writing).rejects.toThrow(ConflictError);
    await expectNothingLeft();
  });

  it.each(cases.slice(1))('does not deadlock with %s that has started first', async (_, { prepare, write }) => {
    await prepare();
    let writing: Promise<unknown> | undefined;
    let deleting: Promise<unknown> | undefined;
    await admin.begin(async tx => {
      // Holds the write at the report row until the deletion waits too.
      await tx`select 1 from putting_league.player_claim_reports where reporter_id = ${reporter} for update`;
      writing = write();
      writing.catch(() => {});
      await waitUntilBlocked(tx);
      deleting = admin`delete from auth.users where id = ${reporter}`.execute();
      deleting.catch(() => {});
      await waitUntilBlocked(tx, 2);
    });
    const [written, deleted] = await Promise.allSettled([writing, deleting]);
    expect(deleted.status).toBe('fulfilled');
    if (written.status === 'rejected') expect(written.reason).toBeInstanceOf(ConflictError);
    await expectNothingLeft();
  });
});

it('keeps the note out of the error, the logs and the response when the write fails', async () => {
  const marker = 'secret-note';
  // Longer than the database allows, so Postgres itself refuses the row.
  const note = marker + 'x'.repeat(500);
  const raw = await upsertReport(db, reporter, first, note).catch(error => error);
  expect(inspect(raw)).toContain(marker);

  const logs = (['debug', 'log', 'info', 'warn', 'error'] as const)
    .map(level => jest.spyOn(console, level).mockImplementation());
  try {
    const error = await report(first, note).catch(e => e);
    const response = await handleError(error);
    const logged = inspect(logs.map(log => log.mock.calls), { showHidden: true, depth: null, maxStringLength: null });
    expect(logged).toContain('23514');
    expect(logged).not.toContain(marker);
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain(marker);

    expect(error).toBeInstanceOf(InternalError);
    expect(error.message).toBe('Could not save a player report (23514).');
    expect(error.cause).toBeUndefined();
    expect(inspect(error, { showHidden: true, depth: null })).not.toContain(marker);
  } finally {
    logs.forEach(log => log.mockRestore());
  }
  expect(await reports()).toHaveLength(0);
});
