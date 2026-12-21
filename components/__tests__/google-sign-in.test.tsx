import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GoogleSignIn } from '../google-sign-in';

const mockSignInWithOAuth = jest.fn();
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { signInWithOAuth: mockSignInWithOAuth } }),
}));

const button = () => screen.getByRole('button', { name: /google/i });

const cookieWrites: string[] = [];

describe('GoogleSignIn', () => {
  beforeAll(() => {
    jest.spyOn(document, 'cookie', 'set').mockImplementation((value: string) => {
      cookieWrites.push(value);
    });
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    cookieWrites.length = 0;
  });

  const clearCookie = 'auth_next=; Max-Age=0; Path=/auth/callback; SameSite=Lax';

  it('remembers next in a short-lived callback-scoped cookie before leaving', async () => {
    let writesAtOAuth: string[] = [];
    mockSignInWithOAuth.mockImplementation(async () => {
      writesAtOAuth = [...cookieWrites];
      return { error: null };
    });
    render(<GoogleSignIn next="/players/42?claim=1" />);

    await userEvent.click(button());

    expect(writesAtOAuth).toEqual([
      clearCookie,
      'auth_next=%2Fplayers%2F42%3Fclaim%3D1; Max-Age=600; Path=/auth/callback; SameSite=Lax',
    ]);
    expect(mockSignInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  });

  it('clears a stale next cookie when there is no next', async () => {
    mockSignInWithOAuth.mockResolvedValue({ error: null });
    render(<GoogleSignIn />);

    await userEvent.click(button());

    expect(cookieWrites).toEqual([clearCookie]);
  });

  it('leaves the cookie cleared when next is too long to store', async () => {
    mockSignInWithOAuth.mockResolvedValue({ error: null });
    render(<GoogleSignIn next={'/' + 'a'.repeat(2000)} />);

    await userEvent.click(button());

    expect(cookieWrites).toEqual([clearCookie]);
    expect(mockSignInWithOAuth).toHaveBeenCalledTimes(1);
  });

  it('starts Google sign-in and stays loading while the browser leaves', async () => {
    mockSignInWithOAuth.mockResolvedValue({ error: null });
    render(<GoogleSignIn />);
    expect(button()).toHaveAttribute('type', 'button');

    await userEvent.click(button());

    expect(mockSignInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    expect(button()).toBeDisabled();
    expect(button()).toHaveTextContent('Redirecting to Google...');
  });

  it('is usable again when Back restores the page from bfcache', async () => {
    mockSignInWithOAuth.mockResolvedValue({ error: null });
    render(<GoogleSignIn />);
    await userEvent.click(button());
    expect(button()).toBeDisabled();

    const restore = new Event('pageshow');
    Object.defineProperty(restore, 'persisted', { value: true });
    act(() => {
      window.dispatchEvent(restore);
    });

    expect(button()).toBeEnabled();
    expect(button()).toHaveTextContent('Continue with Google');
  });

  it('shows an error and clears it on the next attempt', async () => {
    mockSignInWithOAuth
      .mockResolvedValueOnce({ error: new Error('Provider unavailable') })
      .mockResolvedValueOnce({ error: null });
    render(<GoogleSignIn />);

    await userEvent.click(button());
    expect(await screen.findByText('Provider unavailable')).toBeInTheDocument();
    expect(button()).toBeEnabled();

    await userEvent.click(button());
    expect(screen.queryByText('Provider unavailable')).not.toBeInTheDocument();
  });
});
