import { render, screen } from '@testing-library/react';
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
