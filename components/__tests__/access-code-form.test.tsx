import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccessCodeForm } from '../access-code-form';
import { readScoringSession, rememberScoringSession } from '@/lib/utils/scoring-session';

const router = { push: jest.fn(), replace: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => router }));

const mockFetch = jest.fn();
const event = { location: 'Club Hall', event_date: '2026-12-24' };
const main = { code: 'MAIN01', location: 'Club Hall', eventDate: '2026-12-24' };

const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const sentCode = () => JSON.parse(mockFetch.mock.calls[0][1].body).access_code;
const continueButton = () => screen.queryByRole('button', { name: 'Continue scoring' });

describe('AccessCodeForm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = mockFetch;
    sessionStorage.clear();
    localStorage.clear();
  });

  it('submits the code from a link once, without leaving the link in the history', async () => {
    mockFetch.mockResolvedValue(reply({ mode: 'bracket', event }));

    render(<AccessCodeForm initialCode="ABC123" />);

    expect(screen.getByLabelText('Access code')).toHaveValue('ABC123');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/score/matches'));
    expect(router.push).not.toHaveBeenCalled();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(sentCode()).toBe('ABC123');
    expect(readScoringSession()).toEqual({ ...main, code: 'ABC123' });
  });

  it('lets a link win over the remembered code without offering to continue', async () => {
    rememberScoringSession(main);
    let respond: (value: unknown) => void = () => {};
    mockFetch.mockReturnValue(new Promise((resolve) => { respond = resolve; }));

    render(<AccessCodeForm initialCode="SECOND" />);

    expect(continueButton()).not.toBeInTheDocument();
    await act(async () => respond(reply({ mode: 'bracket', event })));
    expect(continueButton()).not.toBeInTheDocument();
    expect(readScoringSession()?.code).toBe('SECOND');
  });

  it('shows the error when the linked code is rejected', async () => {
    mockFetch.mockResolvedValue(reply({ error: 'Invalid access code' }, 404));

    render(<AccessCodeForm initialCode="NOPE" />);

    expect(await screen.findByText('Invalid access code')).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });

  describe('when browser storage is blocked', () => {
    beforeEach(() => {
      const blocked = () => { throw new DOMException('Denied', 'SecurityError'); };
      jest.spyOn(window, 'localStorage', 'get').mockImplementation(blocked);
      jest.spyOn(window, 'sessionStorage', 'get').mockImplementation(blocked);
      mockFetch.mockResolvedValue(reply({ mode: 'bracket', event }));
    });

    afterEach(() => jest.restoreAllMocks());

    it.each(['form', 'link'])('explains why scoring cannot open from the %s', async (source) => {
      render(<AccessCodeForm initialCode={source === 'link' ? 'MAIN01' : undefined} />);
      if (source === 'form') await userEvent.type(screen.getByLabelText('Access code'), 'MAIN01{Enter}');

      expect(await screen.findByRole('alert')).toHaveTextContent(/Allow site data for this site or leave private browsing/);
      expect(screen.getByLabelText('Access code')).toHaveValue('MAIN01');
      expect(router.push).not.toHaveBeenCalled();
      expect(router.replace).not.toHaveBeenCalled();
    });
  });

  it('stays on the form when the tab cannot replace its old code', async () => {
    rememberScoringSession(main);
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    mockFetch.mockResolvedValue(reply({ mode: 'bracket', event }));
    render(<AccessCodeForm />);

    await userEvent.type(screen.getByLabelText('Or enter a different code'), 'SECOND{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent(/blocking site data/);
    expect(router.push).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it('shows only the focused form when no code is remembered', () => {
    render(<AccessCodeForm autoFocus />);

    expect(screen.getByLabelText('Access code')).toHaveValue('');
    expect(screen.getByLabelText('Access code')).toHaveFocus();
    expect(continueButton()).not.toBeInTheDocument();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('continues with the remembered code in one tap', async () => {
    rememberScoringSession(main);
    mockFetch.mockResolvedValue(reply({ mode: 'qualification', event }));
    render(<AccessCodeForm autoFocus />);

    expect(screen.getByText('MAIN01')).toBeInTheDocument();
    expect(screen.getByText('Club Hall · December 24, 2026')).toBeInTheDocument();
    expect(screen.getByLabelText('Or enter a different code')).not.toHaveFocus();
    expect(mockFetch).not.toHaveBeenCalled();

    await userEvent.click(continueButton()!);

    expect(sentCode()).toBe('MAIN01');
    expect(router.push).toHaveBeenCalledWith('/score/qualification');
  });

  it('replaces the remembered code with a different one', async () => {
    rememberScoringSession(main);
    mockFetch.mockResolvedValue(reply({ mode: 'bracket', event }));
    render(<AccessCodeForm />);

    await userEvent.type(screen.getByLabelText('Or enter a different code'), 'SECOND{Enter}');

    expect(sentCode()).toBe('SECOND');
    expect(router.push).toHaveBeenCalledWith('/score/matches');
    sessionStorage.clear();
    expect(readScoringSession()?.code).toBe('SECOND');
  });

  it('keeps the remembered code when a different one is rejected', async () => {
    rememberScoringSession(main);
    mockFetch.mockResolvedValue(reply({ error: 'Invalid access code' }, 404));
    render(<AccessCodeForm />);

    await userEvent.type(screen.getByLabelText('Or enter a different code'), 'NOPE{Enter}');

    expect(await screen.findByText('Invalid access code')).toBeInTheDocument();
    expect(continueButton()).toBeInTheDocument();
    expect(readScoringSession()?.code).toBe('MAIN01');
  });

  it.each([
    ['is unknown', 404, 'Invalid access code'],
    ['no longer accepts scores', 400, 'Event is not accepting scores at this time'],
  ])('forgets the remembered code when it %s', async (_name, status, error) => {
    rememberScoringSession(main);
    mockFetch.mockResolvedValue(reply({ error }, status));
    render(<AccessCodeForm />);

    await userEvent.click(continueButton()!);

    expect(await screen.findByRole('alert')).toHaveTextContent(error);
    expect(continueButton()).not.toBeInTheDocument();
    expect(screen.getByLabelText('Access code')).toBeInTheDocument();
    expect(readScoringSession()).toBeNull();
  });

  it.each([
    ['network failure', () => Promise.reject(new TypeError('Failed to fetch')), /Couldn't check the code/],
    ['rate limit', () => Promise.resolve(reply({ error: 'Too many requests. Please try again later.' }, 429)), /Too many requests/],
    ['server error', () => Promise.resolve(reply({ error: 'Internal server error' }, 500)), /Internal server error/],
    ['unreadable reply', () => Promise.resolve({ ok: false, status: 502, json: async () => { throw new SyntaxError(); } }), /Couldn't check the code/],
  ])('keeps the remembered code after a %s', async (_name, response, message) => {
    rememberScoringSession(main);
    mockFetch.mockImplementation(response);
    render(<AccessCodeForm />);

    await userEvent.click(continueButton()!);

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(continueButton()).toBeEnabled();
    expect(readScoringSession()).toEqual(main);
  });
});
