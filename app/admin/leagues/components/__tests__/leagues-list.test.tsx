import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { LeagueWithRole } from '@/lib/types/league';
import LeaguesList from '../leagues-list';

jest.mock('../create-league-dialog', () => ({ CreateLeagueDialog: () => <button type="button">Create league</button> }));
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));

function league(id: string, overrides: Partial<LeagueWithRole> = {}): LeagueWithRole {
  return {
    id,
    name: `League ${id}`,
    city: null,
    created_at: '2026-01-01T00:00:00Z',
    role: 'admin',
    eventCount: 0,
    activeEventCount: 0,
    season: { first_event_date: null, latest_event_date: null, night_count: 0, nights: [] },
    currentNight: null,
    ...overrides,
  };
}

const confirmSpy = jest.spyOn(window, 'confirm');

beforeEach(() => {
  jest.clearAllMocks();
  confirmSpy.mockReturnValue(false);
});

function cardFor(name: string) {
  return screen.getByRole('link', { name }).closest('li') as HTMLElement;
}

describe('ordinary league admin', () => {
  const leagues = [league('a', { name: 'Owned', role: 'owner' }), league('b', { name: 'Helped', role: 'admin' })];

  it('keeps the My Leagues view, counts and owner-only delete', () => {
    render(<LeaguesList leagues={leagues} />);
    expect(screen.getByRole('heading', { level: 1, name: 'My Leagues' })).toBeInTheDocument();
    expect(screen.getByText('2 leagues you organize · 1 owned')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your leagues' })).toBeInTheDocument();
    expect(within(cardFor('Owned')).getByText('Owner')).toBeInTheDocument();
    expect(within(cardFor('Owned')).getByRole('button', { name: 'Delete Owned' })).toBeInTheDocument();
    expect(within(cardFor('Helped')).getByText('Admin')).toBeInTheDocument();
    expect(within(cardFor('Helped')).queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Site admin access')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Site admin console/ })).not.toBeInTheDocument();
  });

  it('shows no filter', () => {
    render(<LeaguesList leagues={Array.from({ length: 8 }, (_, i) => league(String(i)))} />);
    expect(screen.queryByLabelText('Find a league')).not.toBeInTheDocument();
  });

  it('keeps the plain owner delete confirmation', () => {
    render(<LeaguesList leagues={leagues} />);
    fireEvent.click(within(cardFor('Owned')).getByRole('button', { name: 'Delete Owned' }));
    expect(confirmSpy).toHaveBeenCalledWith('Are you sure you want to delete this league? This action cannot be undone.');
  });

  it('keeps the first-league empty state', () => {
    render(<LeaguesList leagues={[]} />);
    expect(screen.getByText('Start your first league: set it up once, then add a night each week.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your leagues' })).not.toBeInTheDocument();
  });
});

describe('verified site admin', () => {
  const site = (id: string, overrides: Partial<LeagueWithRole> = {}) => league(id, { isSiteAdmin: true, ...overrides });

  it('titles the page All leagues with accurate counts and distinct badges', () => {
    render(
      <LeaguesList
        leagues={[
          site('a', { name: 'Mine', role: 'owner' }),
          site('b', { name: 'Helping', role: 'admin' }),
          site('c', { name: 'Elsewhere', role: null }),
        ]}
      />
    );
    expect(screen.getByRole('heading', { level: 1, name: 'All leagues' })).toBeInTheDocument();
    expect(screen.getByText('3 leagues on the site · 1 owned by you · 1 through site admin access')).toBeInTheDocument();
    expect(within(cardFor('Mine')).getByText('Owner')).toBeInTheDocument();
    expect(within(cardFor('Helping')).getByText('Admin')).toBeInTheDocument();
    const elsewhere = cardFor('Elsewhere');
    expect(within(elsewhere).getByText('Site admin access')).toBeInTheDocument();
    expect(within(elsewhere).queryByText('Owner')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Site admin console/ })).toHaveAttribute('href', '/admin/site');
  });

  it('offers delete on every league, naming the league and its permanent impact unless owned', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    render(
      <LeaguesList
        leagues={[
          site('o', { name: 'Mine', role: 'owner' }),
          site('a', { name: 'Helping', role: 'admin' }),
          site('c', { name: 'Elsewhere', role: null }),
        ]}
      />
    );

    for (const name of ['Elsewhere', 'Helping']) {
      fireEvent.click(within(cardFor(name)).getByRole('button', { name: `Delete ${name}` }));
      const text = confirmSpy.mock.lastCall?.[0];
      expect(text).toContain(`Delete ${name}? You don't own this league.`);
      expect(text).toContain('permanently removes the league and all of its events');
      expect(text).toContain('This action cannot be undone.');
    }

    fireEvent.click(within(cardFor('Mine')).getByRole('button', { name: 'Delete Mine' }));
    expect(confirmSpy).toHaveBeenLastCalledWith('Are you sure you want to delete this league? This action cannot be undone.');
    // Declined every time.
    await waitFor(() => expect(fetchMock).not.toHaveBeenCalled());
  });

  it('filters many leagues by name or city, with an empty state', () => {
    const leagues = [
      site('1', { name: 'Tuesday Putts', city: 'Austin' }),
      site('2', { name: 'Chains Club', city: 'Denver' }),
      ...Array.from({ length: 4 }, (_, i) => site(`x${i}`, { name: `Other ${i}`, role: null })),
    ];
    render(<LeaguesList leagues={leagues} />);
    const filter = screen.getByLabelText('Find a league');

    fireEvent.change(filter, { target: { value: 'denver' } });
    expect(screen.getByText('Showing 1 of 6 leagues')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Chains Club' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Tuesday Putts' })).not.toBeInTheDocument();

    fireEvent.change(filter, { target: { value: 'TUESDAY' } });
    expect(screen.getByRole('link', { name: 'Tuesday Putts' })).toBeInTheDocument();

    fireEvent.change(filter, { target: { value: 'nowhere' } });
    expect(screen.getByText(/No leagues match/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(screen.getAllByRole('link', { name: 'Open league' })).toHaveLength(6);
  });

  it('keeps live night and linked second chance links', () => {
    const night = {
      kind: 'live' as const,
      main: {
        id: 'main-1', event_date: '2026-12-15', status: 'bracket' as const, link_type: null,
        qualification_round_enabled: false, participant_count: 8, paid_count: 8, lane_count: 2,
        entry_fee_per_player: null, match_progress: null, borrowed_lane_labels: [],
      },
      secondChances: [{
        id: 'sc-1', event_date: '2026-12-15', status: 'pre-bracket' as const, link_type: 'second_chance' as const,
        qualification_round_enabled: false, participant_count: 4, paid_count: 4, lane_count: 0,
        entry_fee_per_player: null, match_progress: null, borrowed_lane_labels: [],
      }],
    };
    render(<LeaguesList leagues={[site('c', { name: 'Elsewhere', role: null, currentNight: night })]} />);
    expect(screen.getByRole('link', { name: /Run event/ })).toHaveAttribute('href', '/admin/event/main-1');
    const hrefs = within(cardFor('Elsewhere')).getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(hrefs).toContain('/admin/event/sc-1');
  });
});
