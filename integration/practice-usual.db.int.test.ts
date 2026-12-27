import { randomUUID } from 'node:crypto';
import { BadRequestError, NotFoundError } from '@/lib/errors';
import postgres from 'postgres';
import { authorizeAuthenticated } from '@/lib/services/auth';
import { practiceUsual } from '@/lib/services/practice/usual';
import { closeDb, createTestDb } from './db/harness';

jest.mock('@/lib/services/auth', () => ({ authorizeAuthenticated: jest.fn() }));
const db = createTestDb();
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
const owner = randomUUID();
const other = randomUUID();

beforeAll(async () => {
  await admin`insert into auth.users (id) values (${owner}), (${other})`;
});
afterAll(async () => {
  try {
    await admin`delete from auth.users where id in (${owner}, ${other})`;
  } finally {
    await admin.end();
    await closeDb(db);
  }
});

async function seed(age: string | null, user = owner, mode = 'free') {
  const id = randomUUID();
  await admin`insert into putting_practice.practice_sessions
    (id, owner_id, mode, rules_version, started_at, finished_at, game_points)
    values (${id}, ${user}, ${mode}, 1, '2026-01-01',
      '2026-04-01 12:00:00.123456+00'::timestamptz - ${age}::interval, ${mode === 'free' ? null : 10})`;
  await admin`insert into putting_practice.practice_sets values (${id}, 1, 20, 5, 4)`;
  return id;
}

it('uses the stored finish time and only earlier matching sets at the distances played', async () => {
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: db, user: { id: owner }, isSiteAdmin: true });
  const target = await seed('0 seconds');
  expect(await practiceUsual(target)).toEqual({ distances: [] });
  await admin`insert into putting_practice.practice_sets values
    (${target}, 2, 20, 5, 1), (${target}, 3, 15, 5, 2)`;
  const first = await seed('720 hours');
  await admin`insert into putting_practice.practice_sets values
    (${first}, 2, 20, 10, 2), (${first}, 3, 15, 5, 0), (${first}, 4, 30, 5, 5)`;
  await seed('1 microsecond');
  await seed('720 hours 1 microsecond');
  await seed('0 seconds');
  await seed('-1 microsecond');
  await seed('1 hour', owner, 'ladder');
  const foreign = await seed('1 hour', other);
  const draft = await seed(null);

  expect(await practiceUsual(target)).toEqual({ distances: [
    { distanceFt: 15, attempts: 5, makes: 0 },
    { distanceFt: 20, attempts: 20, makes: 10 },
  ] });
  await expect(practiceUsual(draft)).rejects.toBeInstanceOf(BadRequestError);
  await expect(practiceUsual(foreign)).rejects.toBeInstanceOf(NotFoundError);
  await expect(practiceUsual(randomUUID())).rejects.toBeInstanceOf(NotFoundError);
});
