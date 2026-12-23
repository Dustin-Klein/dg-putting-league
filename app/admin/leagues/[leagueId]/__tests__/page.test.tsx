/** @jest-environment node */
import { ForbiddenError, NotFoundError, UnauthorizedError } from '@/lib/errors';
import { requireLeagueAdmin } from '@/lib/services/auth';
import { canManageLeague, getLeague } from '@/lib/services/league';
import { getLeaguePlan } from '@/lib/services/billing/plan';
import { EventsContent } from '../components/events-content';
import LeagueEventsPage from '../page';

jest.mock('next/navigation', () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
}));
jest.mock('@/lib/services/auth', () => ({ requireLeagueAdmin: jest.fn() }));
jest.mock('@/lib/services/league', () => ({ getLeague: jest.fn(), canManageLeague: jest.fn() }));
jest.mock('@/lib/services/event', () => ({ getEventsByLeagueId: jest.fn().mockResolvedValue([]) }));
jest.mock('@/lib/services/handicap', () => ({
  getHandicapSettings: jest.fn().mockResolvedValue({ settings: { enabled: false }, zones: [] }),
}));
jest.mock('@/lib/services/billing/plan', () => ({ getLeaguePlan: jest.fn() }));
jest.mock('../components/events-content', () => ({ EventsContent: jest.fn(() => null) }));

const LEAGUE_ID = '11111111-1111-4111-8111-111111111111';

function renderPage(tab?: string) {
  return LeagueEventsPage({ params: { leagueId: LEAGUE_ID }, searchParams: Promise.resolve({ tab }) });
}

function contentProps(element: Awaited<ReturnType<typeof renderPage>>) {
  expect(element.type).toBe(EventsContent);
  return element.props as React.ComponentProps<typeof EventsContent>;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getLeague).mockResolvedValue({ id: LEAGUE_ID, name: 'Tuesday Putts', city: null } as never);
  jest.mocked(getLeaguePlan).mockResolvedValue(null);
});

it('passes server-decided site admin management to the page', async () => {
  jest.mocked(requireLeagueAdmin).mockResolvedValue({ user: {}, isAdmin: true, isSiteAdmin: true } as never);
  jest.mocked(canManageLeague).mockResolvedValue(true);
  const props = contentProps(await renderPage('admins'));
  expect(canManageLeague).toHaveBeenCalledWith(LEAGUE_ID);
  expect(props).toMatchObject({ isAdmin: true, isSiteAdmin: true, canManageAdmins: true, initialTab: 'admins' });
});

it('keeps a plain league admin out of the Admins tab', async () => {
  jest.mocked(requireLeagueAdmin).mockResolvedValue({ user: {}, isAdmin: true, isSiteAdmin: false } as never);
  jest.mocked(canManageLeague).mockResolvedValue(false);
  const props = contentProps(await renderPage('admins'));
  expect(props).toMatchObject({ isSiteAdmin: false, canManageAdmins: false, initialTab: 'events' });
});

it('passes plan access through and treats a retired Plan tab link as Events', async () => {
  jest.mocked(requireLeagueAdmin).mockResolvedValue({ user: {}, isAdmin: true, isSiteAdmin: false } as never);
  jest.mocked(canManageLeague).mockResolvedValue(true);
  const plan = { blocked: null, own: { comp: null, paid: null, used: 1, utcToday: '2027-01-01' } };
  jest.mocked(getLeaguePlan).mockResolvedValue(plan);
  expect(contentProps(await renderPage('plan'))).toMatchObject({ plan, initialTab: 'events' });
});

it('sends a viewer whose access ended back to the list instead of an error page', async () => {
  jest.mocked(requireLeagueAdmin).mockRejectedValue(new ForbiddenError('Insufficient permissions'));
  await expect(renderPage()).rejects.toThrow('REDIRECT /admin/leagues');
  expect(getLeague).not.toHaveBeenCalled();
});

it('sends a site admin whose league was deleted back to the list', async () => {
  jest.mocked(requireLeagueAdmin).mockRejectedValue(new NotFoundError('League not found'));
  await expect(renderPage()).rejects.toThrow('REDIRECT /admin/leagues');
  expect(getLeague).not.toHaveBeenCalled();
});

it('sends a signed-out viewer to sign-in', async () => {
  jest.mocked(requireLeagueAdmin).mockRejectedValue(new UnauthorizedError());
  await expect(renderPage()).rejects.toThrow('REDIRECT /auth/login');
});

it('still surfaces unexpected failures', async () => {
  jest.mocked(requireLeagueAdmin).mockRejectedValue(new Error('db down'));
  await expect(renderPage()).rejects.toThrow('db down');
});
