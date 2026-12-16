/** @jest-environment node */
import { NextRequest } from 'next/server';
import { createLeague, parseLeagueName } from '@/lib/services/league';
import { updateSiteLeague } from '@/lib/services/site-admin';
import { LEAGUE_NAME_ERROR } from '@/lib/types/league';
import { POST } from '../route';
import { PATCH } from '../../site-admin/leagues/[leagueId]/route';

jest.mock('@/lib/middleware/rate-limit', () => ({
  withRateLimit: jest.fn(async () => null),
  withStrictRateLimit: jest.fn(async () => null),
}));
jest.mock('@/lib/utils/request-id', () => ({ getRequestId: jest.fn(async () => 'test') }));
// Mirrors the real parseLeagueName (covered by the service tests) without loading the database client.
jest.mock('@/lib/services/league', () => {
  const { leagueNameSchema, LEAGUE_NAME_ERROR } = jest.requireActual('@/lib/types/league');
  const { BadRequestError } = jest.requireActual('@/lib/errors');
  const parseLeagueName = (value: string) => {
    const parsed = leagueNameSchema.safeParse(value);
    if (!parsed.success) throw new BadRequestError(LEAGUE_NAME_ERROR);
    return parsed.data;
  };
  return { parseLeagueName, createLeague: jest.fn() };
});
jest.mock('@/lib/services/site-admin', () => ({ updateSiteLeague: jest.fn() }));

const LEAGUE_ID = '33333333-3333-4333-8333-333333333333';
const expected = { name: 'Tuesday', city: null };
const invalidNames = ['', '  ', 'A\tB', 'A\u0085B', 'A B', 'A B', 'x'.repeat(256)];

const post = (body: unknown) => POST(new NextRequest('http://localhost/api/league', {
  method: 'POST', body: JSON.stringify(body),
}));
const patch = (body: unknown) => PATCH(
  new Request(`http://localhost/api/site-admin/leagues/${LEAGUE_ID}`, { method: 'PATCH', body: JSON.stringify(body) }),
  { params: Promise.resolve({ leagueId: LEAGUE_ID }) },
);

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(createLeague).mockImplementation(async ({ name }) => ({ id: LEAGUE_ID, name: parseLeagueName(name) }) as never);
  jest.mocked(updateSiteLeague).mockImplementation(async (_id, input) => {
    if (input.name !== undefined) parseLeagueName(input.name);
    return {} as never;
  });
});

it.each(invalidNames)('POST /api/league returns the league name message for %j', async name => {
  const response = await post({ name });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: LEAGUE_NAME_ERROR });
});

it.each(invalidNames)('PATCH /api/site-admin/leagues/[id] returns the league name message for %j', async name => {
  const response = await patch({ name, expected, reason: 'correction' });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: LEAGUE_NAME_ERROR });
});

it('keeps the generic messages for other invalid fields', async () => {
  expect(await (await post({ name: 'Tuesday', city: 'x'.repeat(101) })).json()).toEqual({ error: 'Invalid league data' });
  expect(await (await post({ name: 7 })).json()).toEqual({ error: 'Invalid league data' });
  expect(await (await patch({ name: 'Tuesday', expected, reason: 'whim' })).json()).toEqual({ error: 'Invalid request.' });
  expect(await (await patch({ name: 7, expected, reason: 'correction' })).json()).toEqual({ error: 'Invalid request.' });
  expect(createLeague).not.toHaveBeenCalled();
  expect(updateSiteLeague).not.toHaveBeenCalled();
});

it('passes a valid name through to the service', async () => {
  const response = await post({ name: '  Tuesday  ' });
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ name: 'Tuesday' });
});
