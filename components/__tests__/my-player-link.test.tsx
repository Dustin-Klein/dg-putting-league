import type { ComponentProps } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthButton } from '../auth-button';
import { MobileNav } from '../mobile-nav';

const mockGetUser = jest.fn();
const mockOnAuthStateChange = jest.fn();

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ prefetch, ...props }: ComponentProps<'a'> & { prefetch?: boolean }) => (
    <a data-prefetch={String(prefetch)} {...props} />
  ),
}));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }), usePathname: () => '/' }));
jest.mock('../use-site-admin-link', () => ({ SITE_ADMIN_HREF: '/admin/site', useSiteAdminLink: () => false }));
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { getUser: mockGetUser, onAuthStateChange: mockOnAuthStateChange } }),
}));

type AuthListener = (event: string, session: { user: object } | null) => void;
let notify: AuthListener;

function signInAs(user: object | null) {
  mockGetUser.mockResolvedValue({ data: { user } });
  mockOnAuthStateChange.mockImplementation((listener: AuthListener) => {
    notify = listener;
    listener('INITIAL_SESSION', user && { user });
    return { data: { subscription: { unsubscribe: jest.fn() } } };
  });
}

const account = { id: 'user-1', email: 'player@example.com' };

describe.each([
  ['desktop', AuthButton, 'link', async (): Promise<void> => {}],
  ['mobile', MobileNav, 'menuitem', async (): Promise<void> => {
    await userEvent.click(await screen.findByRole('button', { name: 'Open menu' }));
  }],
] as const)('%s menu', (_name, Menu, role, open) => {
  it('links a signed-in account to its player without prefetching', async () => {
    signInAs(account);
    render(<Menu />);
    await open();
    const link = await screen.findByRole(role, { name: 'My player' });
    expect(link).toHaveAttribute('href', '/me');
    expect(link).toHaveAttribute('data-prefetch', 'false');
  });

  it('hides the link when signed out', async () => {
    signInAs(null);
    render(<Menu />);
    await open();
    expect(await screen.findByRole(role, { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole(role, { name: 'My player' })).not.toBeInTheDocument();
  });

  it('removes the link on sign-out', async () => {
    signInAs(account);
    render(<Menu />);
    await open();
    await screen.findByRole(role, { name: 'My player' });
    act(() => notify('SIGNED_OUT', null));
    expect(screen.queryByRole(role, { name: 'My player' })).not.toBeInTheDocument();
  });
});

it('lets a signed-out visitor open Practice from the mobile menu without prefetching', async () => {
  signInAs(null);
  render(<MobileNav />);
  await userEvent.click(await screen.findByRole('button', { name: 'Open menu' }));
  const link = await screen.findByRole('menuitem', { name: 'Practice' });
  expect(link).toHaveAttribute('href', '/practice');
  expect(link).toHaveAttribute('data-prefetch', 'false');
});
