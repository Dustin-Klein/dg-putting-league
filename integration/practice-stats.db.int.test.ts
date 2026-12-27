import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { authorizeAuthenticated } from '@/lib/services/auth';
import { practiceStats } from '@/lib/services/practice/stats';
import { closeDb, createTestDb, withRollback } from './db/harness';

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

it('weights attempts and counts distinct finished sessions of any age for the owner', async () => {
  await withRollback(db, async tx => {
    (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: tx, user: { id: owner }, isSiteAdmin: true });
    expect(await practiceStats('all')).toEqual({
      overall: { sessions: 0, makes: 0, attempts: 0, accuracy: null }, distances: [], bests: [],
    });

    async function seed(age: string | null, points: number | null = null, version = 1, user = owner) {
      const id = randomUUID();
      const mode = points === null ? 'free' : 'ladder';
      await admin`insert into putting_practice.practice_sessions
        (id, owner_id, mode, rules_version, started_at, finished_at, game_points)
        values (${id}, ${user}, ${mode}, ${version}, now() - interval '3 years',
          now() - ${age}::interval, ${points})`;
      await admin`insert into putting_practice.practice_sets values (${id}, 1, 20, 5, 4)`;
      return id;
    }

    const first = await seed('1 hour');
    await admin`insert into putting_practice.practice_sets values
      (${first}, 2, 20, 10, 1), (${first}, 3, 15, 5, 5)`;
    await seed('2 years');
    await seed(null);
    await seed('1 hour', null, 1, other);
    const best = await seed('2 years', 88);
    await seed('1 hour', 51);
    await seed('1 hour', 0);
    await seed('1 hour', 31, 2);
    await seed('1 hour', 99, 1, other);

    expect(await practiceStats('free')).toEqual({
      overall: { sessions: 2, attempts: 25, makes: 14, accuracy: 56 },
      distances: [
        { distanceFt: 15, sessions: 1, attempts: 5, makes: 5, accuracy: 100 },
        { distanceFt: 20, sessions: 2, attempts: 20, makes: 9, accuracy: 45 },
      ],
      bests: [],
    });
    const all = await practiceStats('all');
    expect(all.overall).toMatchObject({ sessions: 6, attempts: 45, makes: 30 });
    expect(all.bests).toEqual([
      { mode: 'ladder', rulesVersion: 1, gamePoints: 88 },
      { mode: 'ladder', rulesVersion: 2, gamePoints: 31 },
    ]);
    await admin`delete from putting_practice.practice_sessions where id = ${best}`;
    expect(await practiceStats('ladder')).toMatchObject({
      overall: { sessions: 3 },
      bests: [{ rulesVersion: 1, gamePoints: 51 }, { rulesVersion: 2, gamePoints: 31 }],
    });
    expect((await practiceStats('pressure_18')).bests).toEqual([]);
  });
});
