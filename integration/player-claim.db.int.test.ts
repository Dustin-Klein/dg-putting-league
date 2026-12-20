import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { authorizeAuthenticated } from '@/lib/services/auth';
import { claimPlayer, getMyPlayerState, unlinkPlayer } from '@/lib/services/player-claim';
import { closeDb, createCountingTestDb, createTestDb } from './db/harness';

jest.mock('@/lib/services/auth', () => ({ authorizeAuthenticated: jest.fn() }));

const db = createTestDb();
const admin = postgres(
  process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
);
const user = randomUUID();
const other = randomUUID();
const first = randomUUID();
const second = randomUUID();

function signIn(id: string) {
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: db, user: { id } });
}

beforeAll(async () => {
  await admin`insert into auth.users (id) values (${user}), (${other})`;
  await admin`insert into public.players (id, full_name) values (${first}, 'First'), (${second}, 'Second')`;
});

beforeEach(async () => {
  await admin`delete from putting_league.player_claims where user_id in (${user}, ${other})`;
  signIn(user);
});

afterAll(async () => {
  try {
    await admin`delete from auth.users where id in (${user}, ${other})`;
    await admin`delete from public.players where id in (${first}, ${second})`;
  } finally {
    await admin.end();
    await closeDb(db);
  }
});

function as<T>(id: string, action: () => Promise<T>) {
  signIn(id);
  return action();
}

function rows() {
  return admin`select user_id, player_id from putting_league.player_claims
    where user_id in (${user}, ${other}) or player_id in (${first}, ${second})`;
}

function expectOneWinner(results: PromiseSettledResult<unknown>[]) {
  expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(results.find(r => r.status === 'rejected')).toMatchObject({ reason: expect.any(ConflictError) });
}

it('links at once, repeats safely and refuses a second player', async () => {
  expect(await getMyPlayerState()).toEqual({ claim: null, claimed: null, report: null });
  expect(await getMyPlayerState(first)).toEqual({ claim: null, claimed: false, report: null });
  await expect(claimPlayer(randomUUID())).rejects.toThrow(NotFoundError);
  const linked = await claimPlayer(first);
  expect(linked).toEqual({
    claim: {
      id: expect.any(String), claimedAt: new Date(linked.claim!.claimedAt).toISOString(),
      player: { id: first, full_name: 'First', player_number: expect.any(Number) },
    },
    claimed: true,
    report: null,
  });
  expect(await claimPlayer(first.toUpperCase())).toEqual(linked);
  await expect(claimPlayer(second)).rejects.toThrow(ConflictError);
  expect(await getMyPlayerState(first)).toEqual(linked);
  expect(await getMyPlayerState(second)).toEqual({ claim: linked.claim, claimed: false, report: null });
  expect(await rows()).toHaveLength(1);
});

it('reads the claim and whether the player is claimed in one statement, so they cannot disagree', async () => {
  const linked = await claimPlayer(first);
  const counting = createCountingTestDb();
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: counting.db, user: { id: user } });
  try {
    let state;
    const { total } = await counting.count(async () => { state = await getMyPlayerState(first); });
    expect(state).toEqual(linked);
    expect(total).toBe(1);
  } finally {
    await closeDb(counting.db);
  }
});

it('lets another account claim only after the holder unlinks', async () => {
  const { claim } = await claimPlayer(first);
  signIn(other);
  expect(await getMyPlayerState(first)).toEqual({ claim: null, claimed: true, report: null });
  await expect(claimPlayer(first)).rejects.toThrow(ConflictError);
  await expect(unlinkPlayer(claim!.id)).rejects.toThrow(ConflictError);
  signIn(user);
  expect(await unlinkPlayer(claim!.id)).toEqual({ claim: null, claimed: false, report: null });
  await expect(unlinkPlayer(claim!.id)).rejects.toThrow(ConflictError);
  signIn(other);
  const next = await claimPlayer(first);
  expect(next.claim!.id).not.toBe(claim!.id);
  await expect(unlinkPlayer(claim!.id)).rejects.toThrow(ConflictError);
  expect([...await rows()]).toEqual([{ user_id: other, player_id: first }]);
});

it('gives one player to only one of two racing accounts', async () => {
  expectOneWinner(await Promise.allSettled([
    as(user, () => claimPlayer(first)), as(other, () => claimPlayer(first)),
  ]));
  expect(await rows()).toHaveLength(1);
});

it('links one account to only one of two racing players', async () => {
  expectOneWinner(await Promise.allSettled([claimPlayer(first), claimPlayer(second)]));
  expect(await rows()).toHaveLength(1);
});

it('returns the same link for the same claim sent twice at once', async () => {
  const [a, b] = await Promise.all([claimPlayer(first), claimPlayer(first)]);
  expect(a).toEqual(b);
  expect(await rows()).toHaveLength(1);
});

it('refuses a claim whose account is hard-deleted meanwhile', async () => {
  const doomed = randomUUID();
  await admin`insert into auth.users (id) values (${doomed})`;
  let claiming: Promise<unknown> | undefined;
  let result: PromiseSettledResult<unknown>;
  try {
    await admin.begin(async tx => {
      await tx`delete from auth.users where id = ${doomed}`;
      claiming = as(doomed, () => claimPlayer(first));
      const deadline = Date.now() + 5000;
      while (!(await tx`select 1 from pg_locks where not granted
        and pg_backend_pid() = any(pg_blocking_pids(pid))`).length) {
        if (Date.now() >= deadline) throw new Error('Claim did not wait for the account row');
      }
    });
  } finally {
    [result] = await Promise.allSettled([claiming]);
    await admin`delete from auth.users where id = ${doomed}`;
  }
  expect(result).toMatchObject({ status: 'rejected', reason: expect.any(ConflictError) });
  expect(await rows()).toHaveLength(0);
});
