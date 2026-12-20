import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MyPlayerClaim, PlayerClaimStatus } from '@/lib/types/player-claim';
import { ClaimControl } from '../claim-control';

let mockListener: (event: string, session: unknown) => void;
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (listener: typeof mockListener) => {
        mockListener = listener;
        return { data: { subscription: { unsubscribe: jest.fn() } } };
      },
    },
  }),
}));

const fetchMock = jest.fn();
const realFetch = global.fetch;

function claim(status: PlayerClaimStatus, here = true, id = 'c1'): MyPlayerClaim {
  return {
    id,
    status,
    requestedAt: '2026-12-19T00:00:00Z',
    player: here
      ? { id: 'p1', player_number: 184, full_name: 'Sam Chains' }
      : { id: 'p2', player_number: 185, full_name: 'Alex Putter' },
  };
}

const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, type: 'basic', json: async () => body });
const respond = (value: MyPlayerClaim | null) => fetchMock.mockResolvedValueOnce(reply({ claim: value }));
const signIn = (id: string | null, anonymous = false) =>
  act(async () => mockListener('SIGNED_IN', id && { user: { id, email: `${id}@example.com`, is_anonymous: anonymous } }));
const sent = (call: number) => ({
  method: fetchMock.mock.calls[call][1].method,
  body: JSON.parse(fetchMock.mock.calls[call][1].body),
});

async function show(value: MyPlayerClaim | null) {
  respond(value);
  const view = render(<ClaimControl playerId="p1" playerNumber="184" />);
  await signIn('u1');
  return view;
}

const signInLink = () => screen.findByRole('link', { name: 'Is this you? Sign in to link this profile' });
const askButton = () => screen.findByRole('button', { name: 'Is this you?' });

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});
afterAll(() => {
  global.fetch = realFetch;
});

describe('ClaimControl', () => {
  it('shows nothing until the account is known, then offers sign-in without asking the API', async () => {
    const { container } = render(<ClaimControl playerId="p1" playerNumber="184" />);
    expect(container).toBeEmptyDOMElement();
    await signIn(null);
    expect(await signInLink()).toHaveAttribute('href', '/auth/login?next=%2Fplayer%2F184');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('treats an anonymous account as signed out', async () => {
    render(<ClaimControl playerId="p1" playerNumber="184" />);
    await signIn('anon', true);
    expect(await signInLink()).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['a redirect', { ok: false, status: 0, type: 'opaqueredirect' }],
    ['a 401', reply({ error: 'Unauthorized' }, 401)],
  ])('treats %s as signed out', async (_name, response) => {
    fetchMock.mockResolvedValueOnce(response);
    render(<ClaimControl playerId="p1" playerNumber="184" />);
    await signIn('u1');
    expect(await signInLink()).toBeInTheDocument();
  });

  it('shows nothing when the request state cannot be loaded', async () => {
    fetchMock.mockResolvedValueOnce(reply({ error: 'Internal' }, 500));
    const { container } = render(<ClaimControl playerId="p1" playerNumber="184" />);
    await signIn('u1');
    expect(container).toHaveTextContent(/^$/);
  });

  it.each([
    ['no request', null],
    ['a rejected request for another player', claim('rejected', false)],
  ])('asks after confirming with %s', async (_name, initial) => {
    const user = userEvent.setup();
    await show(initial);
    await user.click(await askButton());
    expect(screen.getByRole('dialog')).toHaveTextContent(/will see your account email and may get in touch/);
    expect(screen.getByRole('dialog')).toHaveTextContent(/stays public either way/);
    expect(screen.getByRole('dialog')).toHaveTextContent("You're asking as u1@example.com");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    respond(claim('pending'));
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Waiting for a site admin to confirm this is you')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sent(1)).toEqual({ method: 'POST', body: { playerId: 'p1' } });
  });

  it('cancels the request it shows', async () => {
    const user = userEvent.setup();
    await show(claim('pending', true, 'c7'));
    respond(null);
    await user.click(await screen.findByRole('button', { name: 'Cancel request' }));
    expect(await askButton()).toBeInTheDocument();
    expect(sent(1)).toEqual({ method: 'DELETE', body: { claimId: 'c7' } });
  });

  it('lets a rejected player ask again', async () => {
    const user = userEvent.setup();
    await show(claim('rejected'));
    expect(await screen.findByText("Your request wasn't approved")).toBeInTheDocument();
    respond(claim('pending', true, 'c2'));
    await user.click(screen.getByRole('button', { name: 'Ask again' }));
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByRole('button', { name: 'Cancel request' })).toBeInTheDocument();
  });

  it('marks the linked profile', async () => {
    await show(claim('approved'));
    expect(await screen.findByText('This is you')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('links to the profile with the pending request', async () => {
    await show(claim('pending', false));
    expect(await screen.findByRole('link', { name: /Alex Putter/ })).toHaveAttribute('href', '/player/185');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows nothing when linked to another player', async () => {
    const { container } = await show(claim('approved', false));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(container).toHaveTextContent(/^$/);
  });

  it('reloads the state after a conflict', async () => {
    const user = userEvent.setup();
    await show(claim('pending'));
    fetchMock.mockResolvedValueOnce(reply({ error: 'This request is no longer pending.' }, 409));
    respond(claim('approved'));
    await user.click(await screen.findByRole('button', { name: 'Cancel request' }));
    expect(await screen.findByText('This is you')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('This request is no longer pending.');
    expect(screen.queryByRole('button', { name: 'Cancel request' })).not.toBeInTheDocument();
  });

  it('keeps the dialog open with the error when asking fails', async () => {
    const user = userEvent.setup();
    await show(null);
    await user.click(await askButton());
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server. Try again.');
    expect(screen.getByRole('button', { name: 'Send request' })).toBeEnabled();
  });

  it('names the new account in the dialog after a switch', async () => {
    const user = userEvent.setup();
    await show(null);
    respond(null);
    await signIn('u2');
    await user.click(await askButton());
    expect(screen.getByRole('dialog')).toHaveTextContent("You're asking as u2@example.com");
    expect(screen.getByRole('dialog')).not.toHaveTextContent('u1@example.com');
  });

  describe.each([
    ['Is this you?', null],
    ['Ask again', claim('rejected')],
  ])('focus after the dialog opened by "%s"', (name, initial) => {
    it.each([
      ['Escape', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
      ['Not now', (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Not now' }))],
    ])('returns to that button on %s', async (_how, close) => {
      const user = userEvent.setup();
      await show(initial);
      await user.click(await screen.findByRole('button', { name }));
      await close(user);
      await waitFor(() => expect(screen.getByRole('button', { name })).toHaveFocus());
    });

    it('moves to the new status after sending', async () => {
      const user = userEvent.setup();
      await show(initial);
      await user.click(await screen.findByRole('button', { name }));
      respond(claim('pending', true, 'c2'));
      await user.click(screen.getByRole('button', { name: 'Send request' }));
      const region = await screen.findByRole('group', { name: 'Your link to this profile' });
      await waitFor(() => expect(region).toHaveFocus());
      expect(region).toHaveTextContent('Waiting for a site admin to confirm this is you');
    });
  });

  it('keeps focus in the control after cancelling a request', async () => {
    const user = userEvent.setup();
    await show(claim('pending'));
    respond(null);
    await user.click(await screen.findByRole('button', { name: 'Cancel request' }));
    expect(await askButton()).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Your link to this profile' })).toHaveFocus();
  });

  it('drops the previous account and its late answer when the account changes', async () => {
    let answerFirst!: (value: unknown) => void;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
    const { container } = render(<ClaimControl playerId="p1" playerNumber="184" />);
    await signIn('u1');
    respond(claim('approved'));
    await signIn('u2');
    expect(await screen.findByText('This is you')).toBeInTheDocument();
    await act(async () => answerFirst(reply({ error: 'Unauthorized' }, 401)));
    expect(screen.getByText('This is you')).toBeInTheDocument();

    fetchMock.mockReturnValueOnce(new Promise(() => {}));
    await signIn('u3');
    expect(container).toHaveTextContent(/^$/);
  });
});
