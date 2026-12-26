import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { LEGAL_CONTACT_EMAIL } from '@/lib/legal';
import type { BillingState, OwnerCoverage, OwnerPlan } from '@/lib/types/billing';
import LeaguesList from '../leagues-list';

jest.mock('../create-league-dialog', () => ({ CreateLeagueDialog: () => null }));
const mockToast = jest.fn();
const mockRouter = { refresh: jest.fn() };
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const coverage = (used: number, through?: string | null, paid: OwnerCoverage['paid'] = null): OwnerPlan => ({
  comp: through === undefined ? null : { through }, paid, used, utcToday: '2027-06-01',
  enforced: true, ownsLeague: true, billing: null, canSubscribe: false, price: null,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: new Date(2027, 5, 1, 12) });
});
afterEach(() => jest.useRealTimers());

it.each<[string, OwnerPlan, string, RegExp, boolean]>([
  ['2 free nights', coverage(0), '2 free nights left', /shared across all leagues you own/, true],
  ['1 free night', coverage(1), '1 free night left', /shared across all leagues you own/, true],
  ['no free nights', coverage(2), 'No free nights left', /Your first 2 nights are free\. Every night counts toward them, even on coverage or a paid plan\. You need coverage to create another night in any league you own\./, true],
  ['dated coverage', coverage(2, '2027-07-01'), 'Complimentary through Jul 1, 2027', /covered in every league you own\. Later nights can’t be created/, true],
  ['dated coverage with a free night', coverage(1, '2027-07-01'), 'Complimentary through Jul 1, 2027', /every league you own\..*1 left\).*Every new night in your leagues counts toward them too/, true],
  ['open-ended coverage', coverage(2, null), 'Complimentary', /every league you own\..*no end date\. If it’s ever removed, nights created now in your leagues will count toward your 2 free nights\./, false],
])('describes %s', (_, plan, title, detail, contact) => {
  render(<LeaguesList leagues={[]} plan={plan} />);
  const card = screen.getByRole('region', { name: 'Your plan' });
  expect(card).toHaveAttribute('id', 'plan');
  expect(within(card).getByText(title)).toBeInTheDocument();
  expect(within(card).getByText(detail)).toBeInTheDocument();
  expect(within(card).queryAllByRole('link', { name: LEGAL_CONTACT_EMAIL })).toHaveLength(contact ? 1 : 0);
});

const laterText = (left: number) => left > 0
  ? `Later nights use your free nights (${left} left). Every new night in your leagues counts toward them too.`
  : 'Later nights can’t be created, because you have no free nights left.';
const renewingText = (left: number) =>
  'While your subscription renews, you can create nights up to 31 days past each paid period. ' + (left > 0
    ? `New nights count toward your 2 free ones (${left} left). Once your paid or complimentary time runs out, you can only use those left.`
    : 'You have no free nights left. Once your paid or complimentary time runs out, you can’t create more.');

describe.each([0, 1, 2])('paid time with %i free nights left', left => {
  it.each([
    ['renewing', undefined, 'Paid plan', 'Nights dated Jul 1, 2027 or earlier are covered', renewingText],
    ['renewing', '2027-06-20', 'Paid plan', 'Nights dated Jul 1, 2027 or earlier are covered', renewingText],
    ['renewing', '2027-08-01', 'Paid plan', 'Nights dated Aug 1, 2027 or earlier are covered', renewingText],
    ['overdue', undefined, 'Payment overdue', 'Nights dated Jul 1, 2027 or earlier are still covered', laterText],
    ['overdue', '2027-06-20', 'Payment overdue', 'Nights dated Jul 1, 2027 or earlier are still covered', laterText],
    ['overdue', '2027-08-01', 'Complimentary through Aug 1, 2027', 'Nights dated Aug 1, 2027 or earlier are covered', laterText],
    ['ending', undefined, 'Paid through Jul 1, 2027', 'Nights dated Jul 1, 2027 or earlier are covered', laterText],
    ['ending', '2027-06-20', 'Paid through Jul 1, 2027', 'Nights dated Jul 1, 2027 or earlier are covered', laterText],
    ['ending', '2027-08-01', 'Complimentary through Aug 1, 2027', 'Nights dated Aug 1, 2027 or earlier are covered', laterText],
  ] as const)('describes %s with complimentary time through %s', (state, comp, title, covered, rest) => {
    render(<LeaguesList leagues={[]} plan={coverage(2 - left, comp, { state, through: '2027-07-01' })} />);
    const card = within(screen.getByRole('region', { name: 'Your plan' }));
    expect(card.getByText(title)).toBeInTheDocument();
    expect(card.getByText(`${covered} in every league you own. ${rest(left)}`)).toBeInTheDocument();
  });
});

it('shows open-ended complimentary coverage over a renewing plan', () => {
  render(<LeaguesList leagues={[]} plan={coverage(2, null, { state: 'renewing', through: '2027-07-01' })} />);
  expect(screen.getByText('Complimentary')).toBeInTheDocument();
  expect(screen.queryByText('Paid plan')).not.toBeInTheDocument();
});

it('shows no card without a plan', () => {
  render(<LeaguesList leagues={[]} plan={null} />);
  expect(screen.queryByText('Your plan')).not.toBeInTheDocument();
});

it('scrolls to and focuses the card once per arrival by its link', () => {
  const scrollIntoView = jest.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  const arrive = () => render(<LeaguesList leagues={[]} plan={coverage(1)} />).unmount;
  for (const times of [1, 2]) {
    window.history.replaceState(null, '', '/admin/leagues?a=1#plan');
    const leave = arrive();
    expect(scrollIntoView).toHaveBeenCalledTimes(times);
    expect(screen.getByRole('region', { name: 'Your plan' })).toHaveFocus();
    expect(window.location.href).toMatch(/\/admin\/leagues\?a=1$/);
    leave();
    arrive()();
    expect(scrollIntoView).toHaveBeenCalledTimes(times);
  }
});

const show = (overrides: Partial<OwnerPlan>, plan = coverage(1)) => {
  render(<LeaguesList leagues={[]} plan={{ ...plan, ...overrides }} />);
  return screen.getByRole('region', { name: 'Your plan' });
};
const buttons = (card: HTMLElement) => within(card).queryAllByRole('button').map(button => button.textContent);
const contacts = (card: HTMLElement) => within(card).queryAllByRole('link', { name: LEGAL_CONTACT_EMAIL }).length;

it.each<[BillingState, string, number]>([
  ['checkout', 'Waiting for payment. If you didn’t finish paying, you haven’t been charged.', 0],
  ['processing', 'Your subscription has started, but its payment isn’t confirmed yet. Check it under Manage billing.', 0],
  ['renewing', 'Your subscription renews automatically until you cancel.', 0],
  ['overdue', 'Your payment is overdue. Update your card to keep your plan.', 0],
  ['ending', 'Your subscription won’t renew. You can resume it before it ends.', 0],
  ['problem', 'Something is wrong with your subscription. Email', 1],
])('offers only Manage billing while %s', (billing, text, contact) => {
  const card = show({ billing });
  expect(card).toHaveTextContent(text);
  expect(card).not.toHaveTextContent('Nights aren’t limited');
  expect(buttons(card)).toEqual(['Manage billing']);
  expect(contacts(card)).toBe(contact);
});

it('continues an open Checkout without naming a price', () => {
  const card = show({ billing: 'checkout', canSubscribe: true });
  expect(card).toHaveTextContent('If you didn’t finish paying, you can continue. Checkout shows the price.');
  expect(buttons(card)).toEqual(['Continue to payment', 'Manage billing']);
});

it('says a payment is overdue when complimentary coverage lasts longer', () => {
  const card = show({ billing: 'overdue' }, coverage(2, '2027-08-01', { state: 'overdue', through: '2027-07-01' }));
  expect(card).toHaveTextContent('Complimentary through Aug 1, 2027');
  expect(card).toHaveTextContent('Your payment is overdue. Update your card to keep your plan.');
});

it.each([
  ['no coverage', coverage(2), 'You’ve used your 2 free nights, so you’ll need a subscription to create more.', false],
  ['one free night', coverage(1), 'You still have 1 free night, so you don’t need to subscribe yet.', false],
  ['two free nights', coverage(0), 'You still have 2 free nights, so you don’t need to subscribe yet.', false],
  ['dated coverage', coverage(2, '2027-07-01'), 'need a subscription to create more once your current coverage runs out.', true],
  ['paid time left', coverage(1, undefined, { state: 'ending', through: '2027-07-01' }), 'You still have 1 free night', true],
] as const)('explains a subscription before Subscribe with %s', (_, plan, text, covered) => {
  const card = show({ canSubscribe: true, price: { amount: '$5.00', interval: 'month' } }, plan);
  expect(card).toHaveTextContent('You’re charged $5.00 today, then every month until you cancel.');
  expect(card).toHaveTextContent(text);
  expect(/already covered through Jul 1, 2027\. A new subscription still starts, and is charged, today/
    .test(card.textContent!)).toBe(covered);
  expect(within(card).getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
  expect(card).not.toHaveTextContent('Your last subscription has ended.');
  expect(buttons(card)).toEqual(['Subscribe']);
  expect(contacts(card)).toBe(0);
});

it('offers a new subscription after one ended, also when the price is unknown', () => {
  const card = show({ billing: 'ended', canSubscribe: true });
  expect(card).toHaveTextContent('Your last subscription has ended.');
  expect(card).toHaveTextContent('The price is shown before you pay.');
  expect(buttons(card)).toEqual(['Subscribe']);
});

it.each<[BillingState, string, boolean]>([
  ['renewing', 'You don’t need your subscription', true],
  ['overdue', 'Your payment is overdue.You don’t need your subscription', true],
  ['ending', 'Your subscription won’t renew.You don’t need your subscription', false],
  ['checkout', 'You don’t need a subscription', false],
])('tells an owner with open-ended coverage they don’t need a subscription while %s', (billing, text, cancel) => {
  const card = show({ billing }, coverage(0, null));
  expect(card).toHaveTextContent(`${text} while you have complimentary coverage.`);
  expect(/Cancel it so you aren’t charged again/.test(card.textContent!)).toBe(cancel);
  expect(buttons(card)).toEqual(['Manage billing']);
});

it('hides nights and coverage while limits are off', () => {
  const card = show({ billing: 'renewing', enforced: false }, coverage(1, undefined, { state: 'renewing', through: '2027-07-01' }));
  expect(card).toHaveTextContent('Nights aren’t limited right now, so you don’t need a subscription.');
  expect(card).not.toHaveTextContent(/free|covered|Paid plan/);
  expect(buttons(card)).toEqual(['Manage billing']);
});

it('lets a former owner manage billing', () => {
  const card = show({ billing: 'renewing', ownsLeague: false }, coverage(1, undefined, { state: 'renewing', through: '2027-07-01' }));
  expect(card).toHaveTextContent('You don’t own a league right now, so your plan isn’t covering any.');
  expect(card).not.toHaveTextContent('every league you own');
  expect(buttons(card)).toEqual(['Manage billing']);
});

describe('buttons', () => {
  const answer = (status: number, body: unknown) => {
    global.fetch = jest.fn().mockResolvedValue({ ok: status === 200, status, json: async () => body });
  };
  afterEach(() => window.history.replaceState(null, '', '/'));

  it.each([
    ['Continue to payment', 'checkout'],
    ['Manage billing', 'portal'],
  ])('%s goes to the returned page and works again after Back', async (name, path) => {
    // jsdom can only follow a hash.
    answer(200, { url: '#stripe' });
    show({ billing: 'checkout', canSubscribe: true });
    fireEvent.click(screen.getByRole('button', { name }));
    await waitFor(() => expect(window.location.hash).toBe('#stripe'));
    expect(global.fetch).toHaveBeenCalledWith('/api/billing/' + path, { method: 'POST' });
    for (const button of screen.getAllByRole('button', { name: /payment|billing/ })) expect(button).toBeDisabled();
    act(() => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
    expect(screen.getByRole('button', { name })).toBeEnabled();
    expect(mockRouter.refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    [409, 'You don\'t have an active subscription.', 'You don\'t have an active subscription.'],
    [500, 'Internal server error', 'Something went wrong. Wait a minute, then try again. If you can’t cancel here, email ' + LEGAL_CONTACT_EMAIL + '.'],
  ])('shows why a %i failed and refreshes', async (status, error, description) => {
    answer(status, { error });
    show({ billing: 'renewing' });
    fireEvent.click(screen.getByRole('button', { name: 'Manage billing' }));
    await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(1));
    expect(render(<>{mockToast.mock.calls[0][0].description}</>).container).toHaveTextContent(description);
    expect(mockRouter.refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Manage billing' })).toBeEnabled();
  });

  it.each([
    ['Manage billing', true],
    ['Continue to payment', false],
  ])('%s links the contact email when the server can’t be reached: %s', async (name, email) => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    show({ billing: 'checkout', canSubscribe: true });
    fireEvent.click(screen.getByRole('button', { name }));
    await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(1));
    render(<>{mockToast.mock.calls[0][0].description}</>);
    const link = screen.queryByRole('link', { name: LEGAL_CONTACT_EMAIL });
    expect(link?.getAttribute('href')).toBe(email ? `mailto:${LEGAL_CONTACT_EMAIL}` : undefined);
  });
});

it.each<[BillingState | null, boolean]>([['renewing', true], ['ended', false], [null, false]])(
  'warns that deleting a league keeps a subscription that is %s: %s', (billing, warns) => {
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    const league = {
      id: 'a', name: 'Mine', city: null, created_at: '2026-01-01T00:00:00Z', role: 'owner' as const, eventCount: 0,
      activeEventCount: 0, currentNight: null,
      season: { first_event_date: null, latest_event_date: null, night_count: 0, nights: [] },
    };
    render(<LeaguesList leagues={[league]} plan={{ ...coverage(1), billing }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Mine' }));
    expect(/This doesn’t cancel your subscription\./.test(confirm.mock.calls[0][0]!)).toBe(warns);
    confirm.mockRestore();
  });
