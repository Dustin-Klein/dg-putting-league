import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SignUpForm } from '../sign-up-form';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

const mockSignUp = jest.fn();
const mockSignInWithOAuth = jest.fn();
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      signUp: mockSignUp,
      signInWithOAuth: mockSignInWithOAuth,
    },
  }),
}));

describe('SignUpForm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the sign-up form with all fields', () => {
    render(<SignUpForm />);

    // Card title is rendered as a div, check it exists along with button
    const signUpElements = screen.getAllByText('Sign up');
    expect(signUpElements).toHaveLength(2); // Title and button
    expect(screen.getByText('Create a new account')).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/repeat password/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign up/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /login/i })).toHaveAttribute('href', '/auth/login');
  });

  it('links to the terms of service and privacy policy', () => {
    render(<SignUpForm />);

    expect(screen.getByText(/by signing up, you agree/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
  });

  it('shows error when passwords do not match', async () => {
    const user = userEvent.setup();
    render(<SignUpForm />);

    await user.type(screen.getByLabelText(/email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.type(screen.getByLabelText(/repeat password/i), 'differentpassword');
    await user.click(screen.getByRole('button', { name: /sign up/i }));

    expect(await screen.findByText(/passwords do not match/i)).toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it('shows loading state while submitting', async () => {
    const user = userEvent.setup();
    mockSignUp.mockImplementation(() => new Promise(() => {})); // Never resolves

    render(<SignUpForm />);

    await user.type(screen.getByLabelText(/email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.type(screen.getByLabelText(/repeat password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /sign up/i }));

    expect(await screen.findByRole('button', { name: /creating an account/i })).toBeDisabled();
  });

  it('redirects to success page on successful sign-up', async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({ data: { session: null }, error: null });

    render(<SignUpForm />);

    await user.type(screen.getByLabelText(/email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.type(screen.getByLabelText(/repeat password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /sign up/i }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/auth/sign-up-success');
    });
  });

  it.each([
    ['the default page', undefined, { access_token: 'token' }, '/auth/landing'],
    ['an explicit destination', '/player/184', { access_token: 'token' }, '/player/184'],
    ['the success page without a session', '/player/184', null, '/auth/sign-up-success'],
  ])('goes to %s', async (_label, next, session, path) => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({ data: { session }, error: null });

    render(<SignUpForm next={next} />);

    await user.type(screen.getByLabelText(/email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.type(screen.getByLabelText(/repeat password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /sign up/i }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith(path);
    });
  });

  it('keeps the destination on the sign-in link', () => {
    render(<SignUpForm next="/player/184?tab=stats&league=1" />);
    expect(screen.getByRole('link', { name: /login/i })).toHaveAttribute(
      'href',
      '/auth/login?next=%2Fplayer%2F184%3Ftab%3Dstats%26league%3D1'
    );
  });

  it('displays error message on sign-up failure', async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({ data: { session: null }, error: new Error('Email already in use') });

    render(<SignUpForm />);

    await user.type(screen.getByLabelText(/email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.type(screen.getByLabelText(/repeat password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /sign up/i }));

    expect(await screen.findByText(/email already in use/i)).toBeInTheDocument();
  });

  it('calls supabase signUp with correct parameters', async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({ data: { session: null }, error: null });

    render(<SignUpForm />);

    await user.type(screen.getByLabelText(/email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.type(screen.getByLabelText(/repeat password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /sign up/i }));

    await waitFor(() => {
      expect(mockSignUp).toHaveBeenCalledWith({
        email: 'test@example.com',
        password: 'password123',
        options: {
          emailRedirectTo: expect.stringContaining('/leagues'),
        },
      });
    });
  });

  it('starts Google sign-in without submitting the email form', async () => {
    const user = userEvent.setup();
    mockSignInWithOAuth.mockResolvedValue({ error: null });

    render(<SignUpForm />);

    await user.type(screen.getByLabelText(/email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.type(screen.getByLabelText(/repeat password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /continue with google/i }));

    expect(mockSignInWithOAuth).toHaveBeenCalledTimes(1);
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it('passes next to Google sign-in', async () => {
    const user = userEvent.setup();
    mockSignInWithOAuth.mockResolvedValue({ error: null });
    const setCookie = jest.spyOn(document, 'cookie', 'set');

    render(<SignUpForm next="/players/42" />);
    await user.click(screen.getByRole('button', { name: /continue with google/i }));

    expect(setCookie).toHaveBeenCalledWith(expect.stringMatching(/^auth_next=%2Fplayers%2F42;/));
    setCookie.mockRestore();
  });
});
