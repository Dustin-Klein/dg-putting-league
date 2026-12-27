import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/errors';
import { authorizeAuthenticated } from '@/lib/services/auth';
import { currentPractice, startPractice } from '@/lib/services/practice/current';
import { deletePractice, practiceDetail, recordPractice } from '@/lib/services/practice/record';
import { closeDb, createTestDb } from './db/harness';

jest.mock('@/lib/services/auth', () => ({ authorizeAuthenticated: jest.fn() }));
const db = createTestDb();
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
const owner = randomUUID();
const set = { distanceFt: 15, attempts: 5, makes: 3 };
const append = { action: 'append', revision: 0, ...set } as const;
let id: string;

beforeAll(async () => {
  await admin`insert into auth.users (id) values (${owner})`;
});
beforeEach(async () => {
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: db, user: { id: owner } });
  await admin`delete from putting_practice.practice_sessions where owner_id = ${owner}`;
  id = (await startPractice({ id: randomUUID(), mode: 'free' })).id;
});
afterAll(async () => {
  try {
    await admin`delete from auth.users where id = ${owner}`;
  } finally {
    await admin.end();
    await closeDb(db);
  }
});

it('can undo to empty, recover a lost finish response and permanently delete', async () => {
  for (const action of ['finish', 'undo'] as const) {
    await expect(recordPractice(id, { action, revision: 0 })).rejects.toThrow(BadRequestError);
  }
  expect(await recordPractice(id, append)).toMatchObject({ revision: 1, sets: [set] });
  expect(await recordPractice(id, { action: 'undo', revision: 1 })).toMatchObject({ revision: 2, sets: [] });
  await recordPractice(id, { ...append, revision: 2 });
  const finished = await recordPractice(id, { action: 'finish', revision: 3 });
  expect(finished).toMatchObject({ revision: 4, sets: [set], finishedAt: expect.any(String), gamePoints: null });
  expect(await currentPractice()).toBeNull();
  expect(await practiceDetail(id)).toEqual(finished);
  await expect(recordPractice(id, { ...append, revision: 4 })).rejects.toThrow(ConflictError);
  await expect(deletePractice(id, 3)).rejects.toThrow(ConflictError);
  expect(await deletePractice(id, 4)).toBeNull();
  await expect(practiceDetail(id)).rejects.toThrow(NotFoundError);
  expect(await admin`select 1 from putting_practice.practice_sets where session_id = ${id}`).toHaveLength(0);
});

it('hides even the existence of foreign practice sessions from a site admin', async () => {
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: db, user: { id: randomUUID() }, isSiteAdmin: true });
  for (const target of [id, randomUUID()]) {
    await expect(practiceDetail(target)).rejects.toThrow(NotFoundError);
    await expect(recordPractice(target, append)).rejects.toThrow(NotFoundError);
    await expect(deletePractice(target, 0)).rejects.toThrow(NotFoundError);
  }
});

it('applies only one racing append and only one racing finish or delete', async () => {
  const saves = await Promise.allSettled([recordPractice(id, append), recordPractice(id, append)]);
  expect(saves.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(saves.find(r => r.status === 'rejected')).toMatchObject({ reason: expect.any(ConflictError) });
  expect(await practiceDetail(id)).toMatchObject({ revision: 1, sets: [set] });
  const [finish, remove] = await Promise.allSettled([
    recordPractice(id, { revision: 1, action: 'finish' }), deletePractice(id, 1),
  ]);
  if (finish.status === 'fulfilled') {
    expect(remove).toMatchObject({ reason: expect.any(ConflictError) });
    expect(await practiceDetail(id)).toEqual(finish.value);
  } else {
    expect(finish.reason).toBeInstanceOf(NotFoundError);
    expect(remove.status).toBe('fulfilled');
    await expect(practiceDetail(id)).rejects.toThrow(NotFoundError);
  }
});

it('rolls back an append when the revision update fails', async () => {
  // Force the revision increment to overflow after the set has been inserted.
  const revision = 2147483647;
  await admin`update putting_practice.practice_sessions set revision = ${revision} where id = ${id}`;
  await expect(recordPractice(id, { ...append, revision })).rejects.toMatchObject({ cause: { code: '22003' } });
  expect(await practiceDetail(id)).toMatchObject({ revision, sets: [] });
});

it('caps free practice at 100 sets', async () => {
  await admin`insert into putting_practice.practice_sets select ${id}, n, 15, 5, 3 from generate_series(1,99) n`;
  expect((await recordPractice(id, append)).sets).toHaveLength(100);
  await expect(recordPractice(id, { ...append, revision: 1 })).rejects.toThrow(BadRequestError);
});
