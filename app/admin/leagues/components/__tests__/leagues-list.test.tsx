import { fireEvent, render, screen, within } from '@testing-library/react';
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

describe('Manage leagues', () => {
  const leagues = [league('a', { name: 'Owned', role: 'owner' }), league('b', { name: 'Helped', role: 'admin' })];

  it('lists only the viewer\'s leagues with counts and owner-only delete', () => {
    render(<LeaguesList leagues={leagues} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Manage leagues' })).toBeInTheDocument();
    expect(within(cardFor('Owned')).getByRole('link', { name: 'Manage league' })).toHaveAttribute('href', '/admin/leagues/a');
    expect(screen.getByText('2 leagues you organize · 1 owned')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your leagues' })).toBeInTheDocument();
    expect(within(cardFor('Owned')).getByText(/^owner$/i)).toBeInTheDocument();
    expect(within(cardFor('Owned')).getByRole('button', { name: 'Delete Owned' })).toBeInTheDocument();
    expect(within(cardFor('Helped')).getByText(/^admin$/i)).toBeInTheDocument();
    expect(within(cardFor('Helped')).queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Site admin access')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Site admin console/ })).not.toBeInTheDocument();
  });

  it('has no site-wide filter or All leagues mode', () => {
    render(<LeaguesList leagues={Array.from({ length: 8 }, (_, i) => league(String(i)))} />);
    expect(screen.queryByLabelText('Find a league')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'All leagues' })).not.toBeInTheDocument();
  });

  it('uses the plain owner delete confirmation', () => {
    render(<LeaguesList leagues={leagues} />);
    fireEvent.click(within(cardFor('Owned')).getByRole('button', { name: 'Delete Owned' }));
    expect(confirmSpy).toHaveBeenCalledWith('Are you sure you want to delete this league? Only a site admin can recover it, and only in an emergency.');
  });

  it('keeps the first-league empty state', () => {
    render(<LeaguesList leagues={[]} />);
    expect(screen.getByText('Start your first league: set it up once, then add a night each week.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your leagues' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /How do I set up a league/ })).toHaveAttribute('href', '/guide/setup');
  });

  it('hides the setup help once there are leagues', () => {
    render(<LeaguesList leagues={leagues} />);
    expect(screen.queryByRole('link', { name: /How do I set up a league/ })).not.toBeInTheDocument();
  });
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
  render(<LeaguesList leagues={[league('c', { name: 'Tuesday', role: 'owner', currentNight: night })]} />);
  expect(screen.getByRole('link', { name: /Run event/ })).toHaveAttribute('href', '/admin/event/main-1');
  expect(screen.getByRole('link', { name: /View event/ })).toHaveAttribute('href', '/admin/event/main-1');
  const hrefs = within(cardFor('Tuesday')).getAllByRole('link').map((link) => link.getAttribute('href'));
  expect(hrefs).toContain('/admin/event/sc-1');
});
