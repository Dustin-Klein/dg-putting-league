import { render, screen } from '@testing-library/react';
import { getPublicLeaguePage } from '@/lib/services/league/league-service';
import type { PublicEvent } from '@/lib/types/public';
import PublicLeaguePage from '../page';

jest.mock('@/lib/services/league/league-service', () => ({ getPublicLeaguePage: jest.fn() }));

const live: PublicEvent = {
  id: 'ev-1', event_date: '2026-12-15', location: null, status: 'bracket', parent_event_id: null,
  link_type: null, participant_count: 8, match_progress: { played: 1, total: 14 },
};

async function renderPage(viewerIsLeagueAdmin: boolean, events: PublicEvent[] = []) {
  (getPublicLeaguePage as jest.Mock).mockResolvedValue({
    league: { id: 'league-1', name: 'Tuesday Putts', city: 'Austin', event_count: events.length, events },
    viewerIsLeagueAdmin,
  });
  render(await PublicLeaguePage({ params: Promise.resolve({ leagueId: 'league-1' }) }));
}

it('offers a league admin the way to the admin page, beside the live panel', async () => {
  await renderPage(true, [live]);
  expect(screen.getByRole('link', { name: 'Manage league' })).toHaveAttribute('href', '/admin/leagues/league-1');
  expect(screen.getByRole('link', { name: /Watch live/ })).toHaveAttribute('href', '/event/ev-1/bracket');
});

it('has no admin link for other viewers and keeps the plain kicker', async () => {
  await renderPage(false, [live]);
  expect(screen.queryByRole('link', { name: 'Manage league' })).not.toBeInTheDocument();
  expect(screen.getByText('League')).not.toHaveClass('bg-info');
});
