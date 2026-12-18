import { render, screen } from '@testing-library/react';
import type { Player } from '@/lib/types/player';
import type { PlayerLeagueStatistics } from '@/lib/types/player-statistics';
import { PlayerHeader } from '../player-header';

const player: Player = { id: 'p1', full_name: 'Sam Chains', player_number: 42, created_at: '2026-01-01' };

function league(overrides: Partial<PlayerLeagueStatistics>): PlayerLeagueStatistics {
  return {
    leagueId: 'l1',
    leagueName: 'Tuesday Putts',
    eventsPlayed: 3,
    totalWins: 2,
    totalLosses: 1,
    perFrameAverage: 2.1,
    defaultPool: null,
    firstEventDate: '2026-09-01',
    latestEventDate: '2026-12-01',
    isCurrent: true,
    perfectMatches: 0,
    firstPlaceFinishes: 0,
    topThreeFinishes: 0,
    makeRateByDistance: [],
    ...overrides,
  };
}

describe('PlayerHeader', () => {
  it('shows one default pool badge per league that has a setting', () => {
    render(
      <PlayerHeader
        player={player}
        leagues={[
          league({ leagueId: 'l1', leagueName: 'Tuesday Putts', defaultPool: 'A' }),
          league({ leagueId: 'l2', leagueName: 'Chains Club', defaultPool: 'B' }),
          league({ leagueId: 'l3', leagueName: 'No Setting League', defaultPool: null }),
        ]}
      />
    );
    expect(screen.getByText('Default Pool')).toBeInTheDocument();
    expect(screen.getByText('Tuesday Putts').parentElement).toHaveTextContent('Tuesday Putts A');
    expect(screen.getByText('Chains Club').parentElement).toHaveTextContent('Chains Club B');
    expect(screen.queryByText('No Setting League')).not.toBeInTheDocument();
  });

  it('hides default pools when no league has a setting', () => {
    render(<PlayerHeader player={player} leagues={[league({ defaultPool: null })]} />);
    expect(screen.queryByText('Default Pool')).not.toBeInTheDocument();
    expect(screen.queryByText('Tuesday Putts')).not.toBeInTheDocument();
  });
});
