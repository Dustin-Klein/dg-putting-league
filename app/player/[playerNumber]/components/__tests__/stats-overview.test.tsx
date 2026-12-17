import { render, screen, within } from '@testing-library/react';
import type { PlayerLeagueStatistics, PlayerStatistics } from '@/lib/types/player-statistics';
import { StatsOverview } from '../stats-overview';

const statistics = {
  eventsPlayed: 7,
  totalWins: 9,
  totalLosses: 5,
  winRate: 9 / 14,
  perFrameAverage: 2.25,
  perfectMatches: 1,
  firstPlaceFinishes: 2,
  topThreeFinishes: 4,
} as PlayerStatistics;

const tuesday: PlayerLeagueStatistics = {
  leagueId: 'l1',
  leagueName: 'Tuesday Putts',
  eventsPlayed: 5,
  totalWins: 7,
  totalLosses: 3,
  perFrameAverage: 2.4,
  defaultPool: 'A',
};
const chains: PlayerLeagueStatistics = {
  leagueId: 'l2',
  leagueName: 'Chains Club',
  eventsPlayed: 2,
  totalWins: 2,
  totalLosses: 2,
  perFrameAverage: null,
  defaultPool: null,
};

describe('StatsOverview', () => {
  it('shows the combined per-frame average and no league table for one league', () => {
    render(<StatsOverview statistics={statistics} leagues={[tuesday]} />);
    expect(screen.getByText('Per-Frame Average')).toBeInTheDocument();
    expect(screen.getByText('2.250')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('ignores leagues without played events when choosing the tile or the table', () => {
    render(<StatsOverview statistics={statistics} leagues={[tuesday, { ...chains, eventsPlayed: 0 }]} />);
    expect(screen.getByText('Per-Frame Average')).toBeInTheDocument();
    expect(screen.getByText('2.250')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('lists only played leagues in the table', () => {
    const empty = { ...chains, leagueId: 'l3', leagueName: 'Empty League', eventsPlayed: 0 };
    render(<StatsOverview statistics={statistics} leagues={[tuesday, chains, empty]} />);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
    expect(screen.queryByText('Empty League')).not.toBeInTheDocument();
  });

  it('replaces the combined per-frame average with a per-league table for 2+ leagues', () => {
    render(<StatsOverview statistics={statistics} leagues={[tuesday, chains]} />);
    expect(screen.queryByText('2.250')).not.toBeInTheDocument();
    expect(screen.getByText('9W - 5L')).toBeInTheDocument();

    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('Tuesday Putts57–32.400');
    expect(rows[2]).toHaveTextContent('Chains Club22–2-');
  });

  it('shows make % by distance, and hides it when empty', () => {
    const { rerender } = render(
      <StatsOverview
        statistics={statistics}
        makeRateByDistance={[
          { distanceFt: 15, puttsMade: 45, puttsAttempted: 60 },
          { distanceFt: 20, puttsMade: 10, puttsAttempted: 30 },
        ]}
      />
    );
    expect(screen.getByRole('heading', { name: 'Make % by distance' })).toBeInTheDocument();
    expect(screen.getByText('15 ft')).toBeInTheDocument();
    expect(screen.getByText('75.0%')).toBeInTheDocument();
    expect(screen.getByText('45/60')).toBeInTheDocument();
    expect(screen.getByText('20 ft')).toBeInTheDocument();
    expect(screen.getByText('33.3%')).toBeInTheDocument();
    expect(screen.getByText('10/30')).toBeInTheDocument();

    rerender(<StatsOverview statistics={statistics} makeRateByDistance={[]} />);
    expect(screen.queryByRole('heading', { name: 'Make % by distance' })).not.toBeInTheDocument();
  });
});
