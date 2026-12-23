import { act, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import type { LeaguePlanAccess, OwnerCoverage } from '@/lib/types/billing';
import { EventsContent } from '../events-content';

jest.mock('../events-list', () => ({ EventsList: () => <div>Events list</div> }));
jest.mock('../handicap-management', () => ({ HandicapManagement: () => <div>Handicap management</div> }));
jest.mock('../admin-management', () => ({ AdminManagement: () => <div>Admin management</div> }));
jest.mock('../create-event-dialog', () => ({ CreateEventDialog: () => null }));

const base = { league: { name: 'Tuesday Putts', city: 'Austin' }, events: [], leagueId: 'league-1', isAdmin: true };

function tabs() {
  return screen.getAllByRole('tab').map((tab) => tab.textContent);
}

it('keeps the league admin view for a plain admin: no Admins tab, Manage leagues breadcrumb', () => {
  render(<EventsContent {...base} canManageAdmins={false} />);
  expect(tabs()).toEqual(['Events', 'Handicaps']);
  expect(screen.getByRole('link', { name: 'Manage leagues' })).toHaveAttribute('href', '/admin/leagues');
  expect(screen.getByText('League admin')).toHaveClass('bg-info');
  expect(screen.getByRole('link', { name: 'View public page' })).toHaveAttribute('href', '/leagues/league-1');
});

it('keeps the owner view unchanged', () => {
  render(<EventsContent {...base} canManageAdmins isSiteAdmin={false} initialTab="admins" />);
  expect(tabs()).toEqual(['Events', 'Handicaps', 'Admins']);
  expect(screen.getByText('Admin management')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Manage leagues' })).toBeInTheDocument();
});

it('gives a site admin every management tab with an All leagues breadcrumb', () => {
  render(<EventsContent {...base} canManageAdmins isSiteAdmin initialTab="admins" />);
  expect(tabs()).toEqual(['Events', 'Handicaps', 'Admins']);
  expect(screen.getByRole('link', { name: 'All leagues' })).toHaveAttribute('href', '/admin/site/leagues');
  expect(screen.getByText('Site admin')).toHaveClass('bg-info');
  expect(screen.getByText('Admin management')).toBeInTheDocument();
});

const coverage = (used: number, through?: string | null): OwnerCoverage =>
  ({ comp: through === undefined ? null : { through }, used, utcToday: '2027-06-01' });

const owned = (own: OwnerCoverage): LeaguePlanAccess => ({ blocked: null, own });

beforeEach(() => jest.useFakeTimers({ now: new Date(2027, 5, 1, 12) }));
afterEach(() => jest.useRealTimers());

it.each([[coverage(1)], [coverage(1, '2027-07-01')], [coverage(2, null)]])('shows no notice for %j', plan => {
  render(<EventsContent {...base} canManageAdmins plan={owned(plan)} />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it.each([
  [coverage(2), /can’t create new nights right now.*You’ve already created your first 2 nights\. Nights already created aren’t affected\./],
  [coverage(1, '2027-06-15'), /runs through Jun 15, 2027.*1 left/],
  [coverage(2, '2027-07-01'), /runs through Jul 1, 2027.*Later nights can’t be created/],
])('warns the owner above the tabs and links to their plan for %j', (plan, message) => {
  render(<EventsContent {...base} canManageAdmins plan={owned(plan)} />);
  expect(screen.getByRole('status')).toHaveTextContent(message);
  expect(screen.getByRole('link', { name: 'View your plan' })).toHaveAttribute('href', '/admin/leagues#plan');
  expect(tabs()).toEqual(['Events', 'Handicaps', 'Admins']);
});

it('ends coverage at local midnight, not at the UTC date, without a hydration mismatch', () => {
  // The server is already on Jun 2 while the organizer is still on Jun 1.
  jest.setSystemTime(new Date(2027, 5, 1, 23, 58));
  const ui = <EventsContent {...base} canManageAdmins plan={owned({ ...coverage(2, '2027-06-01'), utcToday: '2027-06-02' })} />;
  const container = document.body.appendChild(document.createElement('div'));
  container.innerHTML = renderToString(ui);
  expect(container).toHaveTextContent('can’t create new nights');
  const onRecoverableError = jest.fn();
  render(ui, { container, hydrate: true, onRecoverableError });
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('runs through Jun 1, 2027');
  act(() => jest.advanceTimersByTime(3 * 60_000));
  expect(screen.getByRole('status')).toHaveTextContent('can’t create new nights');
});

it.each([[false], [true]])('tells an admin who is not the owner only that new nights are blocked (site admin %s)', isSiteAdmin => {
  const props = { ...base, canManageAdmins: isSiteAdmin, isSiteAdmin };
  const { rerender } = render(<EventsContent {...props} plan={{ blocked: 'plan', own: null }} />);
  expect(screen.getByRole('status')).toHaveTextContent('You can’t add new nights to this league right now.The league owner’s plan doesn’t cover any more. Ask them to update it.');
  expect(screen.queryByRole('link', { name: 'View your plan' })).not.toBeInTheDocument();
  rerender(<EventsContent {...props} plan={{ blocked: 'no_owner', own: null }} />);
  expect(screen.getByRole('status')).toHaveTextContent('Ask a site admin to assign an owner');
  rerender(<EventsContent {...props} plan={{ blocked: null, own: null }} />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
