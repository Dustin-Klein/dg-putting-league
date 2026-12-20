import { act, render, screen, waitFor, within } from '@testing-library/react';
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
function reported(status: 'open' | 'dismissed', here = true, claimed = true): MyPlayerState {
  return { claim: null, claimed, report: { id: 'r1', status, player: linked(here).claim!.player } };
}
const OPEN_TEXT = 'You reported that this is you. A site admin will review it.';
const DISMISSED_TEXT = "A site admin reviewed your report and didn't move this profile.";
const CLAIMED_BUTTON = 'Already claimed. Is this you?';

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
    expect(await screen.findByRole('button', { name: CLAIMED_BUTTON })).toBeInTheDocument();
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
    [CLAIMED_BUTTON, TAKEN],
    ['Report again', reported('dismissed')],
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
    ['report', reported('dismissed'), 'Report again'],
  ])('closes an open %s dialog without sending it when the account changes', async (_name, initial, opener) => {
    const user = userEvent.setup();
    await show(initial);
    await user.click(await screen.findByRole('button', { name: opener }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    respond(TAKEN);
    await signIn('u2');
    expect(await screen.findByRole('button', { name: CLAIMED_BUTTON })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(['GET', 'GET']);
  });

  describe('reporting a claimed profile', () => {
    const sendButton = () => screen.getByRole('button', { name: 'Send report' });
    const noteBox = () => screen.getByRole('textbox', { name: "How can we tell it's you?" });
    async function openReport(initial: MyPlayerState, opener = CLAIMED_BUTTON) {
      const user = userEvent.setup();
      await show(initial);
      await user.click(await screen.findByRole('button', { name: opener }));
      return user;
    }

    it.each([
      ['a claimed profile', TAKEN, CLAIMED_BUTTON],
      ['a dismissed report', reported('dismissed'), 'Report again'],
    ])('sends a note from %s and shows the open report', async (_name, initial, opener) => {
      const user = await openReport(initial, opener);
      expect(screen.getByRole('dialog')).toHaveTextContent(
        'A site admin will see this note and your account email (u1@example.com).',
      );
      expect(screen.getByRole('dialog')).not.toHaveTextContent(/replaces/);
      expect(noteBox()).toHaveFocus();
      expect(noteBox()).toHaveAttribute('maxlength', '500');
      await user.type(noteBox(), '  {Enter}');
      expect(sendButton()).toBeDisabled();
      await user.type(noteBox(), 'My tag is 184');

      respond(reported('open'));
      await user.click(sendButton());
      expect(await screen.findByText(OPEN_TEXT)).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(fetchMock.mock.calls[1][0]).toBe('/api/me/player/report');
      expect(sent(1)).toEqual({ method: 'POST', body: { playerId: 'p1', note: '  \nMy tag is 184' } });
      await waitFor(() => expect(region()).toHaveFocus());
    });

    it('explains a dismissed report', async () => {
      await show(reported('dismissed'));
      expect(await screen.findByText(DISMISSED_TEXT)).toBeInTheDocument();
    });

    it.each(['open', 'dismissed'] as const)('says it replaces the %s report on another player', async (status) => {
      await openReport(reported(status, false));
      expect(screen.getByRole('dialog')).toHaveTextContent('This replaces your report for Alex Putter.');
    });

    it('offers a direct claim once the profile is free, whatever was reported here', async () => {
      const user = userEvent.setup();
      await show(reported('open', true, false));
      await user.click(await askButton());
      expect(screen.getByRole('button', { name: 'Link profile' })).toBeInTheDocument();
      expect(screen.getByRole('dialog')).not.toHaveTextContent(/your report/);
    });

    it('says that claiming removes a report on another player', async () => {
      const user = userEvent.setup();
      await show(reported('open', false, false));
      await user.click(await askButton());
      expect(screen.getByRole('dialog')).toHaveTextContent('This removes your report for Alex Putter.');
    });

    it.each([
      ['the server is unreachable', () => fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')), 'Could not reach the server. Try again.'],
      ['the server refuses', () => fetchMock.mockResolvedValueOnce(reply({ error: 'Too many requests' }, 429)), 'Too many requests'],
    ])('keeps the note when %s', async (_name, fail, message) => {
      const user = await openReport(TAKEN);
      await user.type(noteBox(), 'My tag is 184');
      fail();
      await user.click(sendButton());
      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(noteBox()).toHaveValue('My tag is 184');
      expect(sendButton()).toBeEnabled();
    });

    it('cannot be closed, edited or sent twice while sending', async () => {
      const user = await openReport(TAKEN);
      await user.type(noteBox(), 'Me');
      const answer = hold();
      await user.click(sendButton());
      await user.keyboard('{Escape}');
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(noteBox()).toHaveAttribute('readonly');
      await answer(reply(reported('open')));
      expect(await screen.findByText(OPEN_TEXT)).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['free', FREE, 'This profile is no longer claimed.', 'Is this you?'],
      ['linked to this account', linked(), 'Your account is already linked to this player.', 'Unlink'],
    ])('reloads when the profile turns out to be %s', async (_name, next, message, button) => {
      const user = await openReport(reported('dismissed'), 'Report again');
      await user.type(noteBox(), 'Me');
      fetchMock.mockResolvedValueOnce(reply({ error: message }, 409));
      respond(next);
      await user.click(sendButton());
      expect(await screen.findByRole('button', { name: button })).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => expect(region()).toHaveFocus());
    });

    it('signs out on a current 401, but keeps the dialog and note when the token was replaced', async () => {
      const user = await openReport(TAKEN);
      await user.type(noteBox(), 'My tag is 184');
      const answer = hold();
      await user.click(sendButton());
      await signIn('u1', { token: 'newer', event: 'TOKEN_REFRESHED' });
      await answer(SIGNED_OUT);
      expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong. Try again.');
      expect(noteBox()).toHaveValue('My tag is 184');

      fetchMock.mockResolvedValueOnce(SIGNED_OUT);
      await user.click(sendButton());
      expect(await signInLink()).toBeInTheDocument();
    });

    it("does not carry one account's note to the next", async () => {
      const user = await openReport(TAKEN);
      await user.type(noteBox(), 'My tag is 184');
      respond(TAKEN);
      await signIn('u2');
      await user.click(await screen.findByRole('button', { name: CLAIMED_BUTTON }));
      expect(noteBox()).toHaveValue('');
      expect(screen.getByRole('dialog')).not.toHaveTextContent('u1@example.com');
    });
  });

  it.each([
    ['claim', FREE, 'Is this you?', 'Link profile', linked()],
    ['unlink', linked(), 'Unlink', 'Unlink', FREE],
    ['report', TAKEN, CLAIMED_BUTTON, 'Send report', reported('open')],
  ])('sends the %s once and keeps focus on its button until it succeeds', async (kind, initial, opener, name, next) => {
    const user = userEvent.setup();
    await show(initial);
    await user.click(await screen.findByRole('button', { name: opener }));
    if (kind === 'report') await user.type(screen.getByRole('textbox'), 'Me');
    const submit = () => screen.getByRole('button', { name });

    const fail = hold();
    await user.dblClick(submit());
    await user.keyboard('{Enter}');
    expect(submit()).toHaveAttribute('aria-disabled', 'true');
    expect(submit()).toHaveFocus();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await fail(reply({ error: 'Too many requests' }, 429));
    expect(screen.getByRole('alert')).toHaveTextContent('Too many requests');
    expect(submit()).toHaveFocus();
    expect(submit()).toHaveAttribute('aria-disabled', 'false');

    respond(next);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(region()).toHaveFocus());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  describe.each([
    ['claim', FREE, 'Is this you?', 'Link profile', linked()],
    ['unlink', linked(), 'Unlink', 'Unlink', FREE],
    ['report', TAKEN, CLAIMED_BUTTON, 'Send report', reported('open')],
  ])('submitting the %s dialog around closing', (kind, initial, opener, name, next) => {
    const submit = () => within(screen.getByRole('dialog', { hidden: true })).getByRole('button', { name, hidden: true });
    async function open(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByRole('button', { name: opener }));
      if (kind === 'report') await user.type(screen.getByRole('textbox'), 'Me');
    }

    describe('while the exit animation runs', () => {
      // jsdom has no animations; with one reported, Radix keeps the closing dialog mounted.
      beforeEach(() => {
        const real = window.getComputedStyle;
        jest.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
          const style = real(element, pseudo);
          if (element.getAttribute('role') === 'dialog') {
            Object.defineProperty(style, 'animationName', {
              configurable: true,
              get: () => (element.getAttribute('data-state') === 'closed' ? 'exit' : 'enter'),
            });
          }
          return style;
        });
      });
      afterEach(() => jest.restoreAllMocks());

      it.each([
        ['a success', () => respond(next), 2],
        ['a conflict', () => { fetchMock.mockResolvedValueOnce(reply({ error: 'Changed.' }, 409)); respond(initial); }, 3],
        ['Escape', null, 1],
        ['Cancel', null, 1],
      ])('ignores it after %s', async (how, answer, requests) => {
        const user = userEvent.setup();
        await show(initial);
        await open(user);
        if (answer) {
          answer();
          await user.click(submit());
        } else if (how === 'Escape') await user.keyboard('{Escape}');
        else await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(screen.getByRole('dialog', { hidden: true })).toHaveAttribute('data-state', 'closed'));

        fetchMock.mockResolvedValue(reply({ error: 'Sent twice.' }, 409));
        await act(async () => submit().click());
        expect(fetchMock).toHaveBeenCalledTimes(requests);
        expect(screen.queryByText('Sent twice.')).not.toBeInTheDocument();
      });
    });

    it.each(['Escape', 'a conflict'])('sends after reopening from %s', async (how) => {
      const user = userEvent.setup();
      await show(initial);
      await open(user);
      if (how === 'Escape') await user.keyboard('{Escape}');
      else {
        fetchMock.mockResolvedValueOnce(reply({ error: 'Changed.' }, 409));
        respond(initial);
        await user.click(submit());
      }
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await open(user);
      const before = fetchMock.mock.calls.length;
      respond(next);
      await user.click(submit());
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(fetchMock).toHaveBeenCalledTimes(before + 1);
    });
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
    expect(await screen.findByRole('button', { name: CLAIMED_BUTTON })).toBeInTheDocument();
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
