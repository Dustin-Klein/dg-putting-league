import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { ConflictError, ForbiddenError } from '@/lib/errors';
import { authorizeAuthenticated } from '@/lib/services/auth';
import { currentPractice, startPractice } from '@/lib/services/practice/current';
import { closeDb, createTestDb } from './db/harness';

jest.mock('@/lib/services/auth', () => ({ authorizeAuthenticated: jest.fn() }));

const db = createTestDb();
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
const owner = randomUUID();
const other = randomUUID();
const start = (id: string = randomUUID()) => startPractice({ id, mode: 'free' });

beforeAll(async () => {
  await admin`insert into auth.users (id) values (${owner}), (${other})`;
});
beforeEach(async () => {
  await admin`delete from putting_practice.practice_sessions where owner_id in (${owner}, ${other})`;
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: db, user: { id: owner } });
});
afterAll(async () => {
  try {
    await admin`delete from auth.users where id in (${owner}, ${other})`;
  } finally {
    await admin.end();
    await closeDb(db);
  }
});

it('resumes the same unlinked account draft for racing retries, with ordered sets and no owner', async () => {
  expect(await currentPractice()).toBeNull();
  const requestId = randomUUID();
  const [a, b] = await Promise.all([start(requestId), start(requestId.toUpperCase())]);
  const id = a.id;
  expect(id).not.toBe(requestId);
  expect(a).toEqual(b);
  expect(a).toEqual({
    id, revision: 0, mode: 'free', rulesVersion: 1, startedAt: expect.any(String), finishedAt: null,
    gamePoints: null, sets: [],
  });
  await admin`insert into putting_practice.practice_sets values (${id}, 2, 20, 5, 1), (${id}, 1, 15, 5, 3)`;
  expect(await currentPractice()).toEqual({ ...a, sets: [
    { distanceFt: 15, attempts: 5, makes: 3 }, { distanceFt: 20, attempts: 5, makes: 1 },
  ] });
  await admin`update putting_practice.practice_sessions set finished_at = clock_timestamp() where id = ${id}`;
  expect(await currentPractice()).toBeNull();
  expect((await start(requestId)).finishedAt).not.toBeNull();
});

it('lets only one competing start win and keeps the draft private even from site admins', async () => {
  const results = await Promise.allSettled([start(), start()]);
  expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(results.find(r => r.status === 'rejected')).toMatchObject({ reason: expect.any(ConflictError) });
  const draft = await currentPractice();
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: db, user: { id: other }, isSiteAdmin: true });
  expect(await currentPractice()).toBeNull();
  expect((await start(draft!.id)).id).not.toBe(draft!.id);
});

it('scopes the same request id independently to each account', async () => {
  const requestId = randomUUID();
  const a = await start(requestId);
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: db, user: { id: other } });
  const b = await start(requestId);
  expect(b.id).not.toBe(a.id);
  expect(await start(requestId)).toEqual(b);
});

it('denies anonymous accounts', async () => {
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: db, user: { id: owner, is_anonymous: true } });
  await expect(currentPractice()).rejects.toThrow(ForbiddenError);
  await expect(start()).rejects.toThrow(ForbiddenError);
});
