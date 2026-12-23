import { render, screen, within } from '@testing-library/react';
import { LEGAL_CONTACT_EMAIL } from '@/lib/legal';
import type { OwnerCoverage } from '@/lib/types/billing';
import LeaguesList from '../leagues-list';

jest.mock('../create-league-dialog', () => ({ CreateLeagueDialog: () => null }));
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));

const coverage = (used: number, through?: string | null): OwnerCoverage =>
  ({ comp: through === undefined ? null : { through }, used, utcToday: '2027-06-01' });

beforeEach(() => jest.useFakeTimers({ now: new Date(2027, 5, 1, 12) }));
afterEach(() => jest.useRealTimers());

it.each<[string, OwnerCoverage, string, RegExp, boolean]>([
  ['2 free nights', coverage(0), '2 free nights left', /shared across all leagues you own/, true],
  ['1 free night', coverage(1), '1 free night left', /shared across all leagues you own/, true],
  ['no free nights', coverage(2), 'No free nights left', /Your first 2 nights are free\. Every night counts toward them, even on coverage\. You need coverage to create another night in any league you own\./, true],
  ['dated coverage', coverage(2, '2027-07-01'), 'Complimentary through Jul 1, 2027', /covered in every league you own\. Later nights can’t be created/, true],
  ['dated coverage with a free night', coverage(1, '2027-07-01'), 'Complimentary through Jul 1, 2027', /every league you own\..*1 left\).*Every night you create now counts toward them too/, true],
  ['open-ended coverage', coverage(2, null), 'Complimentary', /every league you own\..*no end date\. If it’s ever removed, nights you create now will count toward your 2 free nights\./, false],
])('describes %s', (_, plan, title, detail, contact) => {
  render(<LeaguesList leagues={[]} plan={plan} />);
  const card = screen.getByRole('region', { name: 'Your plan' });
  expect(card).toHaveAttribute('id', 'plan');
  expect(within(card).getByText(title)).toBeInTheDocument();
  expect(within(card).getByText(detail)).toBeInTheDocument();
  expect(within(card).queryAllByRole('link', { name: LEGAL_CONTACT_EMAIL })).toHaveLength(contact ? 1 : 0);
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
