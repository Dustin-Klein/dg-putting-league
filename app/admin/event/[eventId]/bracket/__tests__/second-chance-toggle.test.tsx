import { act, fireEvent, render, screen } from '@testing-library/react';
import type { SecondChanceAdminSignup } from '@/lib/types/event';
import { SECOND_CHANCE_POLL_MS } from '@/lib/hooks/use-second-chance-signup';
import PublicBracketPage from '@/app/event/[eventId]/bracket/page';
import AdminBracketPage from '../page';

jest.mock('next/navigation', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('@/lib/supabase/client', () => {
  const channel = { on: () => channel, subscribe: () => channel };
  const auth = { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: jest.fn() } } }) };
  return { createClient: () => ({ channel: () => channel, removeChannel: jest.fn(), auth }) };
});

const bracket = {
  bracket: {
    stage: { id: 1, name: 'Main stage', type: 'double_elimination' }, groups: [], rounds: [], matches: [], participants: [],
  },
  teams: [], participantTeamMap: {}, lanes: [], laneMap: {}, eventStatus: 'bracket',
};
const open: SecondChanceAdminSignup = {
  second_chance_id: 'child-1', pending_players: [{ player_id: 'blake', full_name: 'Blake Ortiz' }],
  pending: ['Blake Ortiz'], signed_up: [], other_signups: 0, knocked_out: 1, entry_fee: null,
};

let signup: SecondChanceAdminSignup | null;
let signupOk: boolean;
let width: number;
let landscape: boolean;
const fetchMock = jest.fn();

const urls = { admin: '/api/event/event-1/second-chance/signup', public: '/api/public/event/event-1/second-chance' };
const countReads = (url: string) => fetchMock.mock.calls.filter(([called]) => called === url).length;
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const rail = () => screen.queryByRole('complementary', { name: 'Second chance' });

beforeEach(() => {
  jest.useFakeTimers();
  sessionStorage.clear();
  signup = open;
  signupOk = true;
  width = 1440;
  landscape = true;
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: width >= Number(/min-width: (\d+)px/.exec(query)?.[1] ?? 0) && (landscape || !query.includes('aspect-ratio')),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));
  fetchMock.mockReset().mockImplementation(async (url: string) =>
    url.includes('/second-chance')
      ? { ok: signupOk, status: signupOk ? 200 : 500, json: async () => ({ signup }) }
      : { ok: true, status: 200, json: async () => bracket });
  global.fetch = fetchMock;
});
afterEach(() => jest.useRealTimers());

it('drops the held names when the second chance is replaced', async () => {
  sessionStorage.setItem('bracket-show-second-chance', 'true');
  render(<AdminBracketPage params={Promise.resolve({ eventId: 'event-1' })} />);
  await advance(0);
  fireEvent.click(button('Present on TV')!);
  await advance(SECOND_CHANCE_POLL_MS - 1000);
  fireEvent.click(screen.getByText('Blake Ortiz'));
  signup = {
    ...open, second_chance_id: 'child-2', pending: ['Reese Ibarra'],
    pending_players: [{ player_id: 'reese', full_name: 'Reese Ibarra' }],
  };
  await advance(1000);

  expect(button('Remove Blake Ortiz')).not.toBeInTheDocument();
  expect(button('Remove Reese Ibarra')).toHaveClass('pointer-events-none');
});

describe.each([
  ['admin', AdminBracketPage, urls.admin, urls.public],
  ['public', PublicBracketPage, urls.public, urls.admin],
] as const)('second chance toggle on the %s bracket page', (kind, Page, url, otherUrl) => {
  const reads = () => countReads(url);
  const openPage = async () => {
    render(<Page params={Promise.resolve({ eventId: 'event-1' })} />);
    await advance(0);
  };

  it('shares one saved choice with the TV view, both ways', async () => {
    await openPage();
    const show = button('Show second chance on TV')!;
    expect(show).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(show);
    expect(button('Hide second chance on TV')).toHaveAttribute('aria-pressed', 'true');
    expect(sessionStorage.getItem('bracket-show-second-chance')).toBe('true');
    expect(reads()).toBe(2);
    await advance(0);

    fireEvent.click(button('Present on TV')!);
    expect(rail()).toBeInTheDocument();
    fireEvent.click(button('Hide second chance')!);
    expect(rail()).not.toBeInTheDocument();
    fireEvent.click(button('Exit (Esc)')!);

    expect(button('Show second chance on TV')).toHaveAttribute('aria-pressed', 'false');
    expect(sessionStorage.getItem('bracket-show-second-chance')).toBe('false');
  });

  it('remembers the choice after a reload', async () => {
    sessionStorage.setItem('bracket-show-second-chance', 'true');
    await openPage();
    expect(button('Hide second chance on TV')).toBeInTheDocument();
  });

  it('keeps to one poll while presenting and after', async () => {
    await openPage();
    expect(reads()).toBe(1);
    fireEvent.click(button('Present on TV')!);
    await advance(SECOND_CHANCE_POLL_MS);
    expect(reads()).toBe(2);
    fireEvent.click(button('Exit (Esc)')!);
    await advance(SECOND_CHANCE_POLL_MS);
    expect(reads()).toBe(3);
    expect(countReads(otherUrl)).toBe(0);
  });

  it('offers to remove a player only to admins', async () => {
    await openPage();
    fireEvent.click(button('Show second chance on TV')!);
    fireEvent.click(button('Present on TV')!);
    expect(screen.getByText('Blake Ortiz')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Blake Ortiz'));
    expect(screen.queryAllByRole('button', { name: 'Remove Blake Ortiz' })).toHaveLength(kind === 'admin' ? 1 : 0);
  });

  it('appears once a read succeeds, and goes when sign-up closes', async () => {
    signupOk = false;
    await openPage();
    expect(button(/second chance/i)).not.toBeInTheDocument();
    expect(button('Present on TV')).toBeInTheDocument();

    signupOk = true;
    await advance(SECOND_CHANCE_POLL_MS);
    expect(button('Show second chance on TV')).toBeInTheDocument();

    signup = null;
    await advance(SECOND_CHANCE_POLL_MS);
    expect(button(/second chance/i)).not.toBeInTheDocument();
  });

  it('does not depend on the shape of the screen', async () => {
    landscape = false;
    width = 800;
    await openPage();
    expect(button('Show second chance on TV')).toBeInTheDocument();
  });

  it('is absent and never read below md', async () => {
    width = 767;
    await openPage();
    await advance(SECOND_CHANCE_POLL_MS);
    expect(button('Hide finished')).toBeInTheDocument();
    expect(button(/second chance/i)).not.toBeInTheDocument();
    expect(reads()).toBe(0);
  });
});
