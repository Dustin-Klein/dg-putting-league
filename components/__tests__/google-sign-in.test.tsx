import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GoogleSignIn } from '../google-sign-in';

const mockSignInWithOAuth = jest.fn();
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { signInWithOAuth: mockSignInWithOAuth } }),
}));

const button = () => screen.getByRole('button', { name: /google/i });

describe('GoogleSignIn', () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
