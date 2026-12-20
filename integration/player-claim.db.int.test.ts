import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { ConflictError, NotFoundError } from '@/lib/errors';
import { authorizeAuthenticated } from '@/lib/services/auth';
import { cancelPlayerClaim, getMyPlayerClaim, requestPlayerClaim } from '@/lib/services/player-claim';
import { closeDb, createTestDb } from './db/harness';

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

it('reuses only the same pending request and protects cancellation by owner and id', async () => {
  expect(await getMyPlayerClaim()).toBeNull();
  await expect(requestPlayerClaim(randomUUID())).rejects.toThrow(NotFoundError);
  const a = await requestPlayerClaim(first);
  expect(await requestPlayerClaim(first.toUpperCase())).toEqual(a);
  await expect(requestPlayerClaim(second)).rejects.toThrow(ConflictError);
  signIn(other);
  await expect(cancelPlayerClaim(a.id)).rejects.toThrow(ConflictError);
  signIn(user);
  await cancelPlayerClaim(a.id);
  expect(await getMyPlayerClaim()).toBeNull();
  const b = await requestPlayerClaim(second);
  await expect(cancelPlayerClaim(a.id)).rejects.toThrow(ConflictError);
  expect(await getMyPlayerClaim()).toEqual(b);
});

it('replaces a rejection with a fresh id and guards against stale cancellation', async () => {
  const a = await requestPlayerClaim(first);
  await admin`update putting_league.player_claims set status='rejected', decided_at=now() where id=${a.id}`;
  expect(await getMyPlayerClaim()).toMatchObject({ status: 'rejected' });
  const b = await requestPlayerClaim(first);
  expect(b.id).not.toBe(a.id);
  await expect(cancelPlayerClaim(a.id)).rejects.toThrow(ConflictError);
  expect(await getMyPlayerClaim()).toEqual(b);
});

it('protects approved links without revealing them to another requester', async () => {
  const a = await requestPlayerClaim(first);
  await admin`update putting_league.player_claims set status='approved', decided_at=now() where id=${a.id}`;
  await expect(cancelPlayerClaim(a.id)).rejects.toThrow(ConflictError);
  await expect(requestPlayerClaim(first)).rejects.toThrow(ConflictError);
  expect(await getMyPlayerClaim()).toEqual({ ...a, status: 'approved' });
  signIn(other);
  expect(await getMyPlayerClaim()).toBeNull();
  const b = await requestPlayerClaim(first);
  expect(b).toEqual({
    id: expect.any(String), requestedAt: new Date(b.requestedAt).toISOString(), status: 'pending',
    player: { id: first, full_name: 'First', player_number: expect.any(Number) },
  });
  expect(b.id).not.toBe(a.id);
});

it('leaves a single row for concurrent requests from one account', async () => {
  const [a, b] = await Promise.all([requestPlayerClaim(first), requestPlayerClaim(first)]);
  expect(a).toEqual(b);
  expect(await admin`select id from putting_league.player_claims where user_id=${user}`).toEqual([{ id: a.id }]);
});
