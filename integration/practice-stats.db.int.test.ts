import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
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

it('weights attempts, counts distinct sessions and compares adjacent 30-day windows', async () => {
  await withRollback(db, async tx => {
    (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: tx, user: { id: owner }, isSiteAdmin: true });
    const [{ anchor }] = await tx.execute<{ anchor: string }>(sql`select now()::text as anchor`);
    const recent = { mode: 'free', period: '30d' } as const;
    const empty = await practiceStats(recent);
    expect(empty.overall).toMatchObject({ sessions: 0, makes: 0, attempts: 0, accuracy: null, change: null });
    expect(empty.distances).toEqual([]);

    async function seed(age: string | null, points: number | null = null, version = 1, user = owner) {
      const id = randomUUID();
      const mode = points === null ? 'free' : 'ladder';
      await admin`insert into putting_practice.practice_sessions
        (id, owner_id, mode, rules_version, started_at, finished_at, game_points)
        values (${id}, ${user}, ${mode}, ${version}, ${anchor}::timestamptz - interval '1 year',
          ${anchor}::timestamptz - ${age}::interval, ${points})`;
      await admin`insert into putting_practice.practice_sets values (${id}, 1, 20, 5, 4)`;
      return id;
    }

    const active = await seed('720 hours');
    await admin`insert into putting_practice.practice_sets values
      (${active}, 2, 20, 10, 1), (${active}, 3, 15, 5, 5)`;
    await seed('720 hours 1 microsecond');
    await seed('1440 hours');
    await seed('1440 hours 1 microsecond');
    await seed(null);
    await seed('1 hour', null, 1, other);
    const best = await seed('1 hour', 51);
    await seed('1 hour', 0);
    await seed('1 hour', 31, 2);
    await seed('1 hour', 99, 1, other);
    await seed('721 hours', 88);

    const stats = await practiceStats(recent);
    expect(stats.overall).toEqual({
      sessions: 1, attempts: 20, makes: 10, accuracy: 50, change: -30,
      previous: { sessions: 2, attempts: 10, makes: 8, accuracy: 80 },
    });
    expect(stats.distances).toMatchObject([
      { distanceFt: 15, sessions: 1, accuracy: 100, change: null },
      { distanceFt: 20, sessions: 1, attempts: 15, makes: 5, accuracy: expect.closeTo(33.3333) },
    ]);
    expect(stats.bests).toEqual([]);
    const all = await practiceStats({ mode: 'all', period: 'all' });
    expect(all.overall).toMatchObject({ sessions: 8, change: null, previous: null });
    expect(all.bests).toEqual([
      { mode: 'ladder', rulesVersion: 1, gamePoints: 88 },
      { mode: 'ladder', rulesVersion: 2, gamePoints: 31 },
    ]);
    const games = { mode: 'ladder', period: '30d' } as const;
    expect((await practiceStats(games)).bests[0].gamePoints).toBe(51);
    await admin`delete from putting_practice.practice_sessions where id = ${best}`;
    expect((await practiceStats(games)).bests[0].gamePoints).toBe(0);
  });
});
