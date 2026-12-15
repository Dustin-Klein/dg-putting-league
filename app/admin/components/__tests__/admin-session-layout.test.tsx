import { getAdminSessionIdentity } from '@/lib/services/auth';
import { AdminSessionBoundary } from '../admin-session-boundary';
import { AdminSessionLayout } from '../admin-session-layout';
import LeaguesLayout from '../../leagues/layout';
import EventLayout from '../../event/layout';

jest.mock('@/lib/services/auth', () => ({ getAdminSessionIdentity: jest.fn() }));
jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }));
jest.mock('next/navigation', () => ({ useRouter: jest.fn() }));

const child = <p>child</p>;

it('passes only the server-verified user and session ids to the boundary', async () => {
  jest.mocked(getAdminSessionIdentity).mockResolvedValue({ userId: 'u', sessionId: 's', extra: 'x' } as never);
  const element = await AdminSessionLayout({ children: child });
  expect(element.type).toBe(AdminSessionBoundary);
  expect(element.props).toEqual({ identity: { userId: 'u', sessionId: 's' }, children: child });
});

it('passes no identity when the server has no admin session', async () => {
  jest.mocked(getAdminSessionIdentity).mockResolvedValue(null);
  const element = await AdminSessionLayout({ children: child });
  expect(element.props.identity).toBeNull();
});

it('wraps both the leagues and event sections', () => {
  for (const Layout of [LeaguesLayout, EventLayout]) {
    const element = Layout({ children: child });
    expect(element.type).toBe(AdminSessionLayout);
    expect(element.props.children).toBe(child);
  }
});
