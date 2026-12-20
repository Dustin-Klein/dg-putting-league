import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthApiError } from '@supabase/supabase-js';
import { LoginForm } from '../login-form';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

const mockSignInWithPassword = jest.fn();
const mockResend = jest.fn();
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      signInWithPassword: mockSignInWithPassword,
      resend: mockResend,
    },
  }),
}));

describe('LoginForm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the login form with all fields', () => {
    render(<LoginForm />);

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText(/players don't need an account/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /forgot password/i })).toHaveAttribute(
      'href',
      '/auth/forgot-password'
    );
    expect(screen.getByRole('link', { name: /create an account/i })).toHaveAttribute('href', '/auth/sign-up');
  });

  it('shows loading state while submitting', async () => {
    const user = userEvent.setup();
    mockSignInWithPassword.mockImplementation(() => new Promise(() => {})); // Never resolves

    render(<LoginForm />);

    await user.type(screen.getByLabelText(/email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByRole('button', { name: /signing in/i })).toBeDisabled();
  });

  it('redirects to admin leagues page on successful login', async () => {
    const user = userEvent.setup();
    mockSignInWithPassword.mockResolvedValue({ error: null });

    render(<LoginForm />);

    await user.type(screen.getByLabelText(/email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/admin/leagues');
    });
  });

  it('displays error message on login failure', async () => {
    const user = userEvent.setup();
    mockSignInWithPassword.mockResolvedValue({
      error: new Error('Invalid login credentials'),
    });

    render(<LoginForm />);

    await user.type(screen.getByLabelText(/email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/password/i), 'wrongpassword');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByText(/invalid login credentials/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /resend/i })).not.toBeInTheDocument();
  });

  it('calls supabase signInWithPassword with correct parameters', async () => {
    const user = userEvent.setup();
    mockSignInWithPassword.mockResolvedValue({ error: null });

    render(<LoginForm />);

    await user.type(screen.getByLabelText(/email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() => {
      expect(mockSignInWithPassword).toHaveBeenCalledWith({
        email: 'test@example.com',
        password: 'password123',
      });
    });
  });

  it('clears error when submitting again', async () => {
    const user = userEvent.setup();
    mockSignInWithPassword
      .mockResolvedValueOnce({ error: new Error('Invalid login credentials') })
      .mockResolvedValueOnce({ error: null });

    render(<LoginForm />);

    // First attempt - failure
    await user.type(screen.getByLabelText(/email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/password/i), 'wrongpassword');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByText(/invalid login credentials/i)).toBeInTheDocument();

    // Second attempt - should clear error during submission
    await user.clear(screen.getByLabelText(/password/i));
    await user.type(screen.getByLabelText(/password/i), 'correctpassword');
    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() => {
      expect(screen.queryByText(/invalid login credentials/i)).not.toBeInTheDocument();
    });
  });

  describe('when the email is not confirmed', () => {
    async function signInUnconfirmed() {
      const user = userEvent.setup();
      mockSignInWithPassword.mockResolvedValueOnce({
        error: new AuthApiError('Email not confirmed', 400, 'email_not_confirmed'),
      });
      render(<LoginForm />);
      await user.type(screen.getByLabelText(/email/i), 'new@example.com');
      await user.type(screen.getByLabelText(/password/i), 'password123');
      await user.click(screen.getByRole('button', { name: /^sign in$/i }));
      return { user, resend: await screen.findByRole('button', { name: /resend confirmation email/i }) };
    }

    it('resends the link to the address that was refused', async () => {
      mockResend.mockResolvedValue({ error: null });
      const { user, resend } = await signInUnconfirmed();
      expect(screen.getByText(/confirm your email before signing in/i)).toBeInTheDocument();

      await user.type(screen.getByLabelText(/email/i), '.edited');
      await user.click(resend);

      expect(await screen.findByRole('status')).toHaveTextContent('new@example.com.');
      expect(mockResend).toHaveBeenCalledWith({
        type: 'signup',
        email: 'new@example.com',
        options: { emailRedirectTo: `${window.location.origin}/auth/confirm` },
      });
      expect(screen.queryByText(/confirm your email before signing in/i)).not.toBeInTheDocument();
    });

    it('shows why a resend failed and allows another try', async () => {
      mockResend.mockResolvedValue({ error: new Error('Email rate limit exceeded') });
      const { user, resend } = await signInUnconfirmed();
      await user.click(resend);

      expect(await screen.findByText('Email rate limit exceeded')).toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(resend).toBeEnabled();
    });

    it('drops the offer on the next sign-in attempt', async () => {
      const { user } = await signInUnconfirmed();
      mockSignInWithPassword.mockResolvedValueOnce({ error: new Error('Invalid login credentials') });
      await user.click(screen.getByRole('button', { name: /^sign in$/i }));

      expect(await screen.findByText(/invalid login credentials/i)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /resend/i })).not.toBeInTheDocument();
    });
  });
});
