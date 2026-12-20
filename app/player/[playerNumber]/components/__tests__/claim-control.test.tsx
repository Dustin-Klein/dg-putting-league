import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MyPlayerState } from '@/lib/types/player-claim';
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

function linked(here = true, id = 'c1'): MyPlayerState {
  return {
    claim: {
      id,
      claimedAt: '2026-12-19T00:00:00Z',
      player: here
        ? { id: 'p1', player_number: 184, full_name: 'Sam Chains' }
        : { id: 'p2', player_number: 185, full_name: 'Alex Putter' },
    },
    claimed: here,
    report: null,
  };
}
const FREE: MyPlayerState = { claim: null, claimed: false, report: null };
const TAKEN: MyPlayerState = { claim: null, claimed: true, report: null };

const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, type: 'basic', json: async () => body });
const respond = (value: MyPlayerState) => fetchMock.mockResolvedValueOnce(reply(value));
const signIn = (id: string | null, { anonymous = false, token = `${id}-token`, event = 'SIGNED_IN' } = {}) =>
  act(async () =>
    mockListener(event, id && { access_token: token, user: { id, email: `${id}@example.com`, is_anonymous: anonymous } }),
  );
/** Leaves the next request waiting until the test answers it. */
function hold() {
  let answer!: (value: unknown) => void;
  fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  return (value: unknown) => act(async () => answer(value));
}
const SIGNED_OUT = reply({ error: 'Unauthorized' }, 401);
const sent = (call: number) => ({
  method: fetchMock.mock.calls[call][1].method,
  body: JSON.parse(fetchMock.mock.calls[call][1].body),
});

async function show(value: MyPlayerState) {
  respond(value);
  const view = render(<ClaimControl playerId="p1" playerNumber="184" />);
  await signIn('u1');
  return view;
}

const signInLink = () => screen.findByRole('link', { name: 'Is this you? Sign in to link this profile' });
const region = () => screen.getByRole('group', { name: 'Your link to this profile' });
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
    await signIn('anon', { anonymous: true });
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

  it('shows nothing when the link cannot be loaded', async () => {
    fetchMock.mockResolvedValueOnce(reply({ error: 'Internal' }, 500));
    const { container } = render(<ClaimControl playerId="p1" playerNumber="184" />);
    await signIn('u1');
    expect(container).toHaveTextContent(/^$/);
  });

  it('links an unclaimed profile after confirming', async () => {
    const user = userEvent.setup();
    await show(FREE);
    await user.click(await askButton());
    expect(fetchMock.mock.calls[0][0]).toBe('/api/me/player?playerId=p1');
    expect(screen.getByRole('dialog')).toHaveTextContent(/links the profile to your account right away/);
    expect(screen.getByRole('dialog')).toHaveTextContent(/doesn't give you access to any league/);
    expect(screen.getByRole('dialog')).toHaveTextContent('Signed in as u1@example.com');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    respond(linked());
    await user.click(screen.getByRole('button', { name: 'Link profile' }));
    expect(await screen.findByText('This is you')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sent(1)).toEqual({ method: 'POST', body: { playerId: 'p1' } });
    await waitFor(() => expect(region()).toHaveFocus());
  });

  it('unlinks the profile after confirming', async () => {
    const user = userEvent.setup();
    await show(linked(true, 'c7'));
    await user.click(await screen.findByRole('button', { name: 'Unlink' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/someone else could claim it/);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    respond(FREE);
    await user.click(screen.getByRole('button', { name: 'Unlink' }));
    expect(await askButton()).toBeInTheDocument();
    expect(sent(1)).toEqual({ method: 'DELETE', body: { claimId: 'c7' } });
    await waitFor(() => expect(region()).toHaveFocus());
  });

  it('says when someone else has claimed the profile', async () => {
    await show(TAKEN);
    expect(await screen.findByText('Already claimed')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([false, true])('shows nothing when linked to another player (this one claimed: %s)', async (claimed) => {
    const { container } = await show({ ...linked(false), claimed });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(container).toHaveTextContent(/^$/);
  });

  it('shows the profile as claimed after losing a race for it', async () => {
    const user = userEvent.setup();
    await show(FREE);
    await user.click(await askButton());
    fetchMock.mockResolvedValueOnce(reply({ error: 'This profile is already claimed.' }, 409));
    respond(TAKEN);
    await user.click(screen.getByRole('button', { name: 'Link profile' }));
    expect(await screen.findByText('Already claimed')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('This profile is already claimed.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(region()).toHaveFocus());
  });

  it('reloads after unlinking a link that has changed', async () => {
    const user = userEvent.setup();
    await show(linked());
    await user.click(await screen.findByRole('button', { name: 'Unlink' }));
    fetchMock.mockResolvedValueOnce(reply({ error: 'Your link to this player has changed.' }, 409));
    respond(FREE);
    await user.click(screen.getByRole('button', { name: 'Unlink' }));
    expect(await askButton()).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Your link to this player has changed.');
  });

  it('keeps the dialog open with the error when linking fails', async () => {
    const user = userEvent.setup();
    await show(FREE);
    await user.click(await askButton());
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await user.click(screen.getByRole('button', { name: 'Link profile' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server. Try again.');
    expect(screen.getByRole('button', { name: 'Link profile' })).toBeEnabled();
  });

  it('names the new account in the dialog after a switch', async () => {
    const user = userEvent.setup();
    await show(FREE);
    respond(FREE);
    await signIn('u2');
    await user.click(await askButton());
    expect(screen.getByRole('dialog')).toHaveTextContent('Signed in as u2@example.com');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('u1@example.com');
  });

  describe.each([
    ['Is this you?', FREE],
    ['Unlink', linked()],
  ])('closing the dialog opened by "%s"', (name, initial) => {
    it.each([
      ['Escape', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
      ['Cancel', (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Cancel' }))],
    ])('with %s changes nothing and returns focus to that button', async (_how, close) => {
      const user = userEvent.setup();
      await show(initial);
      await user.click(await screen.findByRole('button', { name }));
      await close(user);
      await waitFor(() => expect(screen.getByRole('button', { name })).toHaveFocus());
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  it.each([
    ['claim', FREE, 'Is this you?'],
    ['unlink', linked(), 'Unlink'],
  ])('closes an open %s dialog without sending it when the account changes', async (_name, initial, opener) => {
    const user = userEvent.setup();
    await show(initial);
    await user.click(await screen.findByRole('button', { name: opener }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    respond(TAKEN);
    await signIn('u2');
    expect(await screen.findByText('Already claimed')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(['GET', 'GET']);
  });

  it('ignores a late signed-out answer for the previous profile', async () => {
    const answerFirst = hold();
    const { rerender } = render(<ClaimControl playerId="p1" playerNumber="184" />);
    await signIn('u1');
    respond(FREE);
    rerender(<ClaimControl playerId="p2" playerNumber="185" />);
    expect(await askButton()).toBeInTheDocument();
    await answerFirst(SIGNED_OUT);
    expect(await askButton()).toBeInTheDocument();
  });

  it('loads again when a signed-out answer belongs to an earlier session of the account', async () => {
    const answerFirst = hold();
    render(<ClaimControl playerId="p1" playerNumber="184" />);
    await signIn('u1');
    await signIn('u1', { token: 'newer' });
    respond(FREE);
    await answerFirst(SIGNED_OUT);
    expect(await askButton()).toBeInTheDocument();
  });

  it('keeps the dialog through a token refresh and a signed-out answer to the older token', async () => {
    const user = userEvent.setup();
    await show(FREE);
    await user.click(await askButton());
    const answer = hold();
    await user.click(screen.getByRole('button', { name: 'Link profile' }));
    await signIn('u1', { token: 'newer', event: 'TOKEN_REFRESHED' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await answer(SIGNED_OUT);
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong. Try again.');
    expect(screen.getByRole('button', { name: 'Link profile' })).toBeEnabled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('drops the previous player while the next one loads', async () => {
    const { container, rerender } = await show(TAKEN);
    expect(await screen.findByText('Already claimed')).toBeInTheDocument();
    let answer!: (value: unknown) => void;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    rerender(<ClaimControl playerId="p2" playerNumber="185" />);
    expect(container).toHaveTextContent(/^$/);
    await act(async () => answer(reply(FREE)));
    expect(await askButton()).toBeInTheDocument();
  });

  it('drops the previous account and its late answer when the account changes', async () => {
    let answerFirst!: (value: unknown) => void;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
    const { container } = render(<ClaimControl playerId="p1" playerNumber="184" />);
    await signIn('u1');
    respond(linked());
    await signIn('u2');
    expect(await screen.findByText('This is you')).toBeInTheDocument();
    await act(async () => answerFirst(reply({ error: 'Unauthorized' }, 401)));
    expect(screen.getByText('This is you')).toBeInTheDocument();

    fetchMock.mockReturnValueOnce(new Promise(() => {}));
    await signIn('u3');
    expect(container).toHaveTextContent(/^$/);
  });
});
