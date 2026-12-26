/** @jest-environment node */
import { getSiteAdminAccess } from '@/lib/services/auth/auth-service';
import SiteLeaguesPage from '../leagues/page';
import SiteOwnersPage from '../owners/page';
import SiteEventsPage from '../events/page';
import SiteClaimsPage from '../claims/page';
import SiteDeletedPage from '../deleted/page';

jest.mock('next/navigation', () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
}));
jest.mock('@/lib/services/auth/auth-service', () => ({ getSiteAdminAccess: jest.fn() }));
jest.mock('../../components/site-leagues', () => ({ SiteLeagues: () => null }));
jest.mock('../../components/site-owners', () => ({ SiteOwners: () => null }));
jest.mock('../../components/site-events', () => ({ SiteEvents: () => null }));
jest.mock('../../components/site-claims', () => ({ SiteClaims: () => null }));
jest.mock('../../components/site-deleted', () => ({ SiteDeleted: () => null }));

const LEAGUE_ID = '33333333-3333-4333-8333-333333333333';
const OWNER_ID = 'abcdef11-1111-4111-8111-111111111111';

const renderEvents = (leagueId?: string) => SiteEventsPage({ searchParams: Promise.resolve({ leagueId }) });
const renderOwners = (ownerId?: string | string[]) => SiteOwnersPage({ searchParams: Promise.resolve({ ownerId }) });

beforeEach(() => jest.clearAllMocks());

it.each([
  ['not a site admin', { isSiteAdmin: false, aal2: false }],
  ['a site admin without a verified second factor', { isSiteAdmin: true, aal2: false }],
])('sends %s back to the gate', async (_label, access) => {
  jest.mocked(getSiteAdminAccess).mockResolvedValue(access);
  await expect(SiteLeaguesPage()).rejects.toThrow('REDIRECT /admin/site');
  await expect(renderOwners()).rejects.toThrow('REDIRECT /admin/site');
  await expect(renderEvents()).rejects.toThrow('REDIRECT /admin/site');
  await expect(SiteClaimsPage()).rejects.toThrow('REDIRECT /admin/site');
  await expect(SiteDeletedPage()).rejects.toThrow('REDIRECT /admin/site');
});

it('renders every page for a verified site admin', async () => {
  jest.mocked(getSiteAdminAccess).mockResolvedValue({ isSiteAdmin: true, aal2: true });
  await expect(SiteLeaguesPage()).resolves.toBeTruthy();
  await expect(renderOwners()).resolves.toBeTruthy();
  await expect(renderEvents()).resolves.toBeTruthy();
  await expect(SiteClaimsPage()).resolves.toBeTruthy();
  await expect(SiteDeletedPage()).resolves.toBeTruthy();
});

/** The props of the first element that takes `prop`. */
function findProps(node: unknown, prop: string): Record<string, unknown> | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const { props } = node as { props?: Record<string, unknown> };
  if (props && prop in props) return props;
  const children = props?.children;
  for (const child of Array.isArray(children) ? children : [children]) {
    const found = findProps(child, prop);
    if (found) return found;
  }
  return undefined;
}

it('passes only a well-formed league filter to the events list', async () => {
  jest.mocked(getSiteAdminAccess).mockResolvedValue({ isSiteAdmin: true, aal2: true });
  const passed = async (id: string) => findProps(await renderEvents(id), 'initialLeagueId')?.initialLeagueId;
  expect(await passed(LEAGUE_ID)).toBe(LEAGUE_ID);
  expect(await passed('not-a-uuid')).toBe('');
});

it('passes only a well-formed owner ID to the owners list', async () => {
  jest.mocked(getSiteAdminAccess).mockResolvedValue({ isSiteAdmin: true, aal2: true });
  const passed = async (id?: string | string[]) => findProps(await renderOwners(id), 'ownerId');
  expect(await passed(OWNER_ID)).toEqual({ ownerId: OWNER_ID });
  expect(await passed(OWNER_ID.toUpperCase())).toEqual({ ownerId: OWNER_ID });
  for (const ignored of [undefined, '', 'not-a-uuid', [OWNER_ID, OWNER_ID]]) {
    expect(await passed(ignored)).toEqual({ ownerId: undefined });
  }
});
