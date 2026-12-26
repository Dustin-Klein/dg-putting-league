import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { GET } from '@/app/api/practice/sessions/route';
import { authorizeAuthenticated } from '@/lib/services/auth';
import type { PracticeHistoryPage } from '@/lib/types/practice';
import { closeDb, createTestDb } from './db/harness';

jest.mock('@/lib/services/auth', () => ({ authorizeAuthenticated: jest.fn() }));
jest.mock('@/lib/middleware/rate-limit', () => ({ withPracticeRateLimit: jest.fn() }));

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

async function history(cursor?: string): Promise<PracticeHistoryPage> {
  const url = new URL('http://localhost/api/practice/sessions');
  if (cursor) url.searchParams.set('cursor', cursor);
  const response = await GET(new Request(url));
  expect(response.status).toBe(200);
  return response.json();
}

it('paginates tied timestamps and sub-millisecond differences even when the boundary row is deleted', async () => {
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: db, user: { id: owner } });
  await admin`insert into putting_practice.practice_sessions (id, owner_id, mode, rules_version)
    values (gen_random_uuid(), ${owner}, 'free', 1)`;
  await admin`insert into putting_practice.practice_sets
    select id, 1, 10, 5, 3 from putting_practice.practice_sessions where owner_id = ${owner}`;
  expect(await history()).toEqual({ sessions: [], nextCursor: null });
  const ids = Array.from({ length: 21 }, () => randomUUID()).sort().reverse();
  await admin`insert into putting_practice.practice_sessions
    (id, owner_id, mode, rules_version, started_at, finished_at, game_points)
    select id, ${owner}, 'ladder', 1, '2026-01-01', '2026-01-02 12:00:00.123456+00', 24
    from unnest(${ids}::uuid[]) as id`;
  const older = randomUUID();
  await admin`insert into putting_practice.practice_sessions
    (id, owner_id, mode, rules_version, started_at, finished_at)
    values (${older}, ${owner}, 'free', 1, '2026-01-01', '2026-01-02 12:00:00.123455+00')`;
  await admin`insert into putting_practice.practice_sets
    select id, n, 15, 5, n from putting_practice.practice_sessions cross join generate_series(1,2) n
    where owner_id = ${owner} and finished_at is not null`;
  const page = await history();
  expect(page.sessions.map(row => row.id)).toEqual(ids.slice(0, 20));
  expect(page.sessions[0]).toEqual({
    id: ids[0], gamePoints: 24, mode: 'ladder', rulesVersion: 1, revision: 0,
    finishedAt: '2026-01-02T12:00:00.123456Z', makes: 3, attempts: 10,
  });
  expect(page.nextCursor).toBeTruthy();
  await admin`delete from putting_practice.practice_sessions where id = ${ids[19]}`;
  const last = await history(page.nextCursor!);
  expect(last.sessions.map(row => row.id)).toEqual([ids[20], older]);
  expect(last.nextCursor).toBeNull();
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: db, user: { id: other }, isSiteAdmin: true });
  expect(await history(page.nextCursor!)).toEqual({ sessions: [], nextCursor: null });
});
