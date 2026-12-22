import { render, screen, within } from '@testing-library/react';
import type { SiteAdminAuditEntry } from '@/lib/types/site-admin';
import { RecentActivity } from '../recent-activity';

const ME = '11111111-1111-4111-8111-111111111111';
const NEW_OWNER = '22222222-2222-4222-8222-222222222222';
const LEAGUE = '33333333-3333-4333-8333-333333333333';
const EVENT = '44444444-4444-4444-8444-444444444444';
const OTHER = '55555555-5555-4555-8555-555555555555';

function entry(overrides: Partial<SiteAdminAuditEntry>): SiteAdminAuditEntry {
  return {
    id: overrides.action ?? 'x',
    createdAt: '2026-12-15T10:00:00Z',
    actorId: ME,
    targetId: LEAGUE,
    targetLabel: null,
    subjectId: null,
    subjectEmail: null,
    actorEmail: null,
    action: 'update_league',
    reason: 'correction',
    changedFields: [],
    ...overrides,
  };
}

it('labels oversight actions, reasons, edited fields and the affected account', () => {
  render(
    <RecentActivity
      userId={ME}
      audit={[
        entry({ action: 'transfer_league_owner', reason: 'organizer_request', changedFields: ['owner'], subjectId: NEW_OWNER }),
        entry({ action: 'update_league', reason: 'correction', changedFields: ['name', 'city'] }),
        entry({ action: 'update_event', targetId: EVENT, reason: 'cleanup', changedFields: ['event_date', 'location'] }),
        entry({ action: 'delete_event', targetId: EVENT, reason: 'cleanup' }),
      ]}
    />
  );
  const items = within(screen.getByRole('list', { name: 'Site admin changes' })).getAllByRole('listitem');

  expect(within(items[0]).getByText('Owner transferred')).toBeInTheDocument();
  expect(within(items[0]).getByText('Organizer request')).toBeInTheDocument();
  expect(within(items[0]).getByText('League')).toBeInTheDocument();
  expect(within(items[0]).getByText('New owner')).toBeInTheDocument();
  expect(within(items[0]).getByText(NEW_OWNER)).toBeInTheDocument();
  expect(within(items[0]).queryByText(/Owner$/)).not.toBeInTheDocument();

  expect(within(items[1]).getByText('League edited')).toBeInTheDocument();
  expect(within(items[1]).getByText(/Correction/)).toHaveTextContent('Correction · Name, City');

  expect(within(items[2]).getByText('Event edited')).toBeInTheDocument();
  expect(within(items[2]).getByText(/Cleanup/)).toHaveTextContent('Cleanup · Date, Location');
  expect(within(items[2]).getByText('Event')).toBeInTheDocument();

  expect(within(items[3]).getByText('Event deleted')).toBeInTheDocument();
  expect(within(items[3]).queryByText('Account')).not.toBeInTheDocument();
});

it('shows replaced access codes on event and renamed league restores', () => {
  render(
    <RecentActivity
      userId={ME}
      audit={[
        entry({ action: 'restore_event', targetId: EVENT, changedFields: ['access_code'] }),
        entry({ action: 'restore_league', changedFields: ['name', 'access_code'] }),
      ]}
    />
  );
  const items = screen.getAllByRole('listitem');
  expect(within(items[0]).getByText(/Correction/)).toHaveTextContent('Correction · Access code');
  expect(within(items[1]).getByText(/Correction/)).toHaveTextContent('Correction · Name, Access code');
});

it('names the added or removed league admin', () => {
  render(
    <RecentActivity
      userId={ME}
      audit={[
        entry({ action: 'add_league_admin', reason: 'coverage', changedFields: ['admins'], subjectId: NEW_OWNER }),
        entry({ action: 'remove_league_admin', reason: 'security', changedFields: ['admins'], subjectId: NEW_OWNER }),
        entry({ action: 'delete_league', reason: 'cleanup' }),
      ]}
    />
  );
  const items = within(screen.getByRole('list', { name: 'Site admin changes' })).getAllByRole('listitem');
  expect(within(items[0]).getByText('League admin added')).toBeInTheDocument();
  expect(within(items[0]).getByText('Admin')).toBeInTheDocument();
  expect(within(items[0]).getByText('Coverage')).toBeInTheDocument();
  expect(within(items[1]).getByText('League admin removed')).toBeInTheDocument();
  expect(within(items[1]).getByText('Security')).toBeInTheDocument();
  expect(within(items[2]).getByText('League deleted')).toBeInTheDocument();
  expect(within(items[2]).getByText('Cleanup')).toBeInTheDocument();
});

it('labels coverage changes with the account and reason', () => {
  const row = { targetId: NEW_OWNER, subjectEmail: 'owner@example.test', changedFields: ['coverage' as const] };
  render(
    <RecentActivity
      userId={ME}
      audit={[
        entry({ ...row, action: 'set_owner_coverage', reason: 'organizer_request' }),
        entry({ ...row, action: 'remove_owner_coverage', reason: 'cleanup' }),
      ]}
    />
  );
  const items = screen.getAllByRole('listitem');
  [
    ['Owner coverage set', 'Organizer request'],
    ['Owner coverage removed', 'Cleanup'],
  ].forEach((texts, i) => {
    for (const text of [...texts, 'Account', 'owner@example.test']) expect(within(items[i]).getByText(text)).toBeInTheDocument();
    expect(within(items[i]).queryByText('League')).not.toBeInTheDocument();
  });
});

it('labels a removed player link with the player and the account', () => {
  render(
    <RecentActivity
      userId={ME}
      audit={[
        entry({
          action: 'remove_player_link',
          reason: 'account_unavailable',
          targetId: OTHER,
          targetLabel: '#184',
          subjectId: NEW_OWNER,
          subjectEmail: 'sam@example.com',
        }),
      ]}
    />
  );
  const item = screen.getByRole('listitem');
  for (const text of ['Player link removed', 'Account unavailable', 'Player', '#184', 'Account', 'sam@example.com']) {
    expect(within(item).getByText(text)).toBeInTheDocument();
  }
});

it('labels both rows of a moved link and a dismissed report', () => {
  const row = { targetId: OTHER, targetLabel: '#184', subjectId: NEW_OWNER, subjectEmail: 'sam@example.com' };
  render(
    <RecentActivity
      userId={ME}
      audit={[
        entry({ ...row, action: 'assign_player_link', reason: 'evidence' }),
        entry({ ...row, action: 'remove_player_link', reason: 'moved' }),
        entry({ ...row, action: 'dismiss_player_report', reason: 'holder_confirmed' }),
      ]}
    />
  );
  const items = screen.getAllByRole('listitem');
  [
    ['Player link assigned', 'Other evidence', 'Account'],
    ['Player link removed', 'Moved to the reporter', 'Account'],
    ['Player report dismissed', 'Linked account confirmed', 'Reporter'],
  ].forEach((texts, i) => {
    for (const text of [...texts, '#184', 'sam@example.com']) expect(within(items[i]).getByText(text)).toBeInTheDocument();
  });
});

/** The ID sits in a closed disclosure next to the label: reachable, but not shown in place of it. */
function hiddenId(item: HTMLElement, id: string) {
  const details = within(item).getByText(id).closest('details');
  expect(details).not.toBeNull();
  expect(details).not.toHaveAttribute('open');
  return details as HTMLDetailsElement;
}

it('shows captured labels and emails, keeping each ID one click away', () => {
  render(
    <RecentActivity
      userId={ME}
      audit={[
        entry({
          action: 'transfer_league_owner',
          changedFields: ['owner'],
          targetLabel: 'Tuesday Putts',
          subjectId: NEW_OWNER,
          subjectEmail: 'new@example.com',
        }),
        entry({ action: 'delete_event', targetId: EVENT, targetLabel: 'Tuesday Putts · 2026-12-15 · second chance' }),
        entry({ action: 'add_league_admin', changedFields: ['admins'], subjectId: NEW_OWNER, subjectEmail: null }),
      ]}
    />
  );
  const items = within(screen.getByRole('list', { name: 'Site admin changes' })).getAllByRole('listitem');
  expect(within(items[0]).getByText('Tuesday Putts')).toBeInTheDocument();
  expect(within(items[0]).getByText('new@example.com')).toBeInTheDocument();
  hiddenId(items[0], LEAGUE);
  hiddenId(items[0], NEW_OWNER);
  expect(within(items[1]).getByText('2026-12-15').parentElement).toHaveTextContent('Tuesday Putts · 2026-12-15 · second chance');
  const eventId = hiddenId(items[1], EVENT);
  expect(within(eventId).getByText('Show ID')).toBeInTheDocument();
  expect(within(eventId).getByRole('button', { name: 'Copy event ID' })).toBeInTheDocument();
  // Falls back to the bare UUIDs when nothing was captured.
  expect(within(items[2]).getByText(LEAGUE).closest('details')).toBeNull();
  expect(within(items[2]).getByText(NEW_OWNER).closest('details')).toBeNull();
});

it('names the actor by email and, for access changes, the target account by email', () => {
  render(
    <RecentActivity
      userId={ME}
      audit={[
        entry({ action: 'grant', reason: 'onboarding', targetId: NEW_OWNER, subjectEmail: 'new@example.com', actorId: OTHER, actorEmail: 'other@example.com' }),
        entry({ action: 'revoke', reason: 'offboarding', targetId: NEW_OWNER, subjectEmail: null, actorId: OTHER, actorEmail: null }),
        entry({ action: 'bootstrap', reason: 'onboarding', targetId: ME, actorId: null }),
      ]}
    />
  );
  const items = within(screen.getByRole('list', { name: 'Site admin changes' })).getAllByRole('listitem');
  expect(within(items[0]).getByText('Account')).toBeInTheDocument();
  expect(within(items[0]).getByText('new@example.com')).toBeInTheDocument();
  hiddenId(items[0], NEW_OWNER);
  expect(within(items[0]).getByText('other@example.com')).toBeInTheDocument();
  hiddenId(items[0], OTHER);

  expect(within(items[1]).getByText(NEW_OWNER).closest('details')).toBeNull();
  expect(within(items[1]).getByText(OTHER).closest('details')).toBeNull();

  expect(within(items[2]).getAllByText('You')).toHaveLength(1);
  expect(within(items[2]).getByText('System')).toBeInTheDocument();
});

it('keeps the date in an event label on one line', () => {
  render(
    <RecentActivity
      userId={ME}
      audit={[entry({ action: 'delete_event', targetId: EVENT, targetLabel: 'Tuesday Putts · 2026-12-28 · second chance' })]}
    />
  );
  const date = screen.getByText('2026-12-28');
  expect(date).toHaveClass('whitespace-nowrap');
  expect(date.parentElement).toHaveTextContent('Tuesday Putts · 2026-12-28 · second chance');
});
