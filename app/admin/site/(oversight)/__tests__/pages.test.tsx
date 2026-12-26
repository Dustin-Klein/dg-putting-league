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

const renderEvents = (leagueId?: string) => SiteEventsPage({ searchParams: Promise.resolve({ leagueId }) });

beforeEach(() => jest.clearAllMocks());

it.each([
  ['not a site admin', { isSiteAdmin: false, aal2: false }],
  ['a site admin without a verified second factor', { isSiteAdmin: true, aal2: false }],
])('sends %s back to the gate', async (_label, access) => {
  jest.mocked(getSiteAdminAccess).mockResolvedValue(access);
  await expect(SiteLeaguesPage()).rejects.toThrow('REDIRECT /admin/site');
  await expect(SiteOwnersPage()).rejects.toThrow('REDIRECT /admin/site');
  await expect(renderEvents()).rejects.toThrow('REDIRECT /admin/site');
  await expect(SiteClaimsPage()).rejects.toThrow('REDIRECT /admin/site');
  await expect(SiteDeletedPage()).rejects.toThrow('REDIRECT /admin/site');
});

it('renders every page for a verified site admin', async () => {
  jest.mocked(getSiteAdminAccess).mockResolvedValue({ isSiteAdmin: true, aal2: true });
  await expect(SiteLeaguesPage()).resolves.toBeTruthy();
  await expect(SiteOwnersPage()).resolves.toBeTruthy();
  await expect(renderEvents()).resolves.toBeTruthy();
  await expect(SiteClaimsPage()).resolves.toBeTruthy();
  await expect(SiteDeletedPage()).resolves.toBeTruthy();
});

it('passes only a well-formed league filter to the events list', async () => {
  jest.mocked(getSiteAdminAccess).mockResolvedValue({ isSiteAdmin: true, aal2: true });
  const find = (node: unknown): Record<string, unknown> | undefined => {
    if (!node || typeof node !== 'object') return undefined;
    const element = node as { props?: { initialLeagueId?: string; children?: unknown } };
    if (element.props && 'initialLeagueId' in element.props) return element.props;
    const children = element.props?.children;
    for (const child of Array.isArray(children) ? children : [children]) {
      const found = find(child);
      if (found) return found;
    }
    return undefined;
  };
  expect(find(await renderEvents(LEAGUE_ID))?.initialLeagueId).toBe(LEAGUE_ID);
  expect(find(await renderEvents('not-a-uuid'))?.initialLeagueId).toBe('');
});
