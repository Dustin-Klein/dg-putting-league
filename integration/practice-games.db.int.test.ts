import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { POST } from '@/app/api/practice/current/route';
import { BadRequestError, ConflictError } from '@/lib/errors';
import { authorizeAuthenticated } from '@/lib/services/auth';
import { currentPractice } from '@/lib/services/practice/current';
import { practiceDetail, recordPractice } from '@/lib/services/practice/record';
import type { PracticeSession } from '@/lib/types/practice';
import { gameProgress } from '@/lib/utils/practice-rules';
import { closeDb, createTestDb } from './db/harness';

jest.mock('@/lib/services/auth', () => ({ authorizeAuthenticated: jest.fn() }));
jest.mock('@/lib/middleware/rate-limit', () => ({ withPracticeRateLimit: jest.fn() }));
const db = createTestDb();
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
const owner = randomUUID();

beforeAll(async () => {
  await admin`insert into auth.users (id) values (${owner})`;
  (authorizeAuthenticated as jest.Mock).mockResolvedValue({ pg: db, user: { id: owner } });
});
afterAll(async () => {
  try {
    await admin`delete from auth.users where id = ${owner}`;
  } finally {
    await admin.end();
    await closeDb(db);
  }
});

it.each([
  { mode: 'ladder', stations: [10, 15, 20, 25, 30, 30], attempts: 5, points: 100 },
  { mode: 'pressure_18', stations: Array(6).fill([15, 25, 20]).flat() as number[], attempts: 1, points: 12 },
])('plays $mode and stores the server score only on confirmed finish', async ({ mode, stations, attempts, points }) => {
  const response = await POST(new Request('http://localhost/api/practice/current', {
    method: 'POST', body: JSON.stringify({ id: randomUUID(), mode }),
  }));
  expect(response.status).toBe(200);
  let session: PracticeSession = await response.json();
  const { id } = session;
  expect(session).toMatchObject({ mode, rulesVersion: 1, gamePoints: null });
  const append = (distanceFt: number, makes: number, count = attempts) => recordPractice(id, {
    action: 'append', distanceFt, makes, attempts: count, revision: session.revision,
  });
  const undo = () => recordPractice(id, { action: 'undo', revision: session.revision });
  const finish = () => recordPractice(id, { action: 'finish', revision: session.revision });

  await expect(append(50, 0)).rejects.toThrow(BadRequestError);
  await expect(append(stations[0], 0, attempts + 1)).rejects.toThrow(BadRequestError);
  session = await append(stations[0], attempts);
  await expect(finish()).rejects.toThrow(BadRequestError);
  session = await undo();
  expect(gameProgress(session)?.points).toBe(0);

  for (const [index, distance] of stations.entries()) {
    expect(gameProgress(session)?.next).toEqual({ distanceFt: distance, attempts });
    session = await append(distance, mode === 'ladder' ? 5 : Number(index % 3 > 0));
    expect(session.gamePoints).toBeNull();
  }
  expect(await currentPractice()).toEqual(session);
  expect(gameProgress(session)).toMatchObject({ next: null, points });
  await expect(append(stations[0], 0)).rejects.toThrow(BadRequestError);
  session = await undo();
  await expect(finish()).rejects.toThrow(BadRequestError);
  session = await append(stations.at(-1)!, attempts);
  const completed = await finish();
  expect(completed).toMatchObject({ gamePoints: points, finishedAt: expect.any(String) });
  await expect(finish()).rejects.toThrow(ConflictError);
  expect(await practiceDetail(id)).toEqual(completed);
});
