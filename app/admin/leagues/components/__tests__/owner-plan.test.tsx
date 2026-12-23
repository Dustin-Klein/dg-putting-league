import { render, screen, within } from '@testing-library/react';
import { LEGAL_CONTACT_EMAIL } from '@/lib/legal';
import type { OwnerCoverage } from '@/lib/types/billing';
import LeaguesList from '../leagues-list';

jest.mock('../create-league-dialog', () => ({ CreateLeagueDialog: () => null }));
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));

const coverage = (used: number, through?: string | null, paid: OwnerCoverage['paid'] = null): OwnerCoverage =>
  ({ comp: through === undefined ? null : { through }, paid, used, utcToday: '2027-06-01' });

beforeEach(() => jest.useFakeTimers({ now: new Date(2027, 5, 1, 12) }));
afterEach(() => jest.useRealTimers());

it.each<[string, OwnerCoverage, string, RegExp, boolean]>([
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
