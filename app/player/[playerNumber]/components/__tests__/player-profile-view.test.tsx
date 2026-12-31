import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  PlayerEventHistory,
  PlayerLeagueStatistics,
  PlayerProfile,
} from '@/lib/types/player-statistics';
import { PlayerProfileView, type ProfileParams } from '../player-profile-view';

jest.mock('../handicap-card', () => ({ HandicapCard: () => null }));

beforeAll(() => {
  // Radix Select relies on pointer capture and scrollIntoView, which jsdom lacks.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});

function league(overrides: Partial<PlayerLeagueStatistics>): PlayerLeagueStatistics {
  return {
    leagueId: 'l1',
    leagueName: 'Tuesday Putts',
    eventsPlayed: 3,
    totalWins: 6,
    totalLosses: 2,
    perFrameAverage: 2.2,
    defaultPool: 'A',
    firstEventDate: '2026-09-01',
    latestEventDate: '2026-12-08',
    isCurrent: true,
    perfectMatches: 1,
    firstPlaceFinishes: 1,
    topThreeFinishes: 2,
    makeRateByDistance: [],
    ...overrides,
  };
}

function event(overrides: Partial<PlayerEventHistory>): PlayerEventHistory {
  return {
    eventId: 'e1',
    eventDate: '2026-12-08',
    leagueId: 'l1',
    leagueName: 'Tuesday Putts',
    eventLocation: null,
    pool: 'A',
    placement: 2,
    wins: 3,
    losses: 1,
    teammateId: null,
    teammateName: 'Sam Ortiz',
    teammates: [{ name: 'Sam Ortiz', player_number: 7 }],
    seed: null,
    ...overrides,
  };
}

const tuesday = league({
  makeRateByDistance: [{ distanceFt: 20, puttsMade: 36, puttsAttempted: 45 }],
});
const thursday = league({
  leagueId: 'l2',
  leagueName: 'Thursday Doubles',
  eventsPlayed: 1,
  totalWins: 1,
  totalLosses: 2,
  perFrameAverage: 1.9,
  defaultPool: 'B',
  latestEventDate: '2026-12-03',
  firstPlaceFinishes: 0,
  topThreeFinishes: 0,
});
const past = league({
  leagueId: 'l3',
  leagueName: 'Winter Indoor 2025',
  isCurrent: false,
  eventsPlayed: 2,
  totalWins: 2,
  totalLosses: 3,
  perFrameAverage: 1.7,
  defaultPool: null,
  firstEventDate: '2025-01-07',
  latestEventDate: '2025-03-04',
});

const history = [
  event({ eventId: 'e1', eventDate: '2026-12-08' }),
  event({ eventId: 'e2', eventDate: '2026-12-01', placement: 1 }),
  event({ eventId: 'e3', eventDate: '2026-12-03', leagueId: 'l2', leagueName: 'Thursday Doubles' }),
  event({ eventId: 'e4', eventDate: '2025-03-04', leagueId: 'l3', leagueName: 'Winter Indoor 2025', teammateName: 'Lee Park', teammates: [{ name: 'Lee Park', player_number: 9 }] }),
];

function profile(overrides: Partial<PlayerProfile> = {}): PlayerProfile {
  return {
    player: { id: 'p1', full_name: 'Jordan Reyes', player_number: 184, created_at: '2025-01-01' },
    statistics: {
      eventsPlayed: 6,
      totalWins: 9,
      totalLosses: 7,
      winRate: 9 / 16,
      perFrameAverage: 2.0,
      perfectMatches: 2,
      firstPlaceFinishes: 1,
      topThreeFinishes: 3,
    },
    leagues: [tuesday, thursday, past],
    makeRateByDistance: [
      { distanceFt: 15, puttsMade: 40, puttsAttempted: 50 },
      { distanceFt: 20, puttsMade: 90, puttsAttempted: 120 },
    ],
    eventHistory: history,
    ongoingEvents: [],
    ...overrides,
  };
}

function Harness({ data, initial = {} }: { data: PlayerProfile; initial?: Partial<ProfileParams> }) {
  const [params, setParams] = useState<ProfileParams>({ tab: null, league: null, season: null, ...initial });
  return (
    <PlayerProfileView
      profile={data}
      playerNumber="184"
      params={params}
      onParamsChange={(changes) => setParams((prev) => ({ ...prev, ...changes }))}
    />
  );
}

function headline() {
  const strip = document.querySelector<HTMLElement>('section[aria-labelledby="headline-heading"]');
  if (!strip) throw new Error('headline strip not rendered');
  return strip;
}

describe('PlayerProfileView', () => {
  it('headlines the newest current league with career figures underneath', () => {
    render(<Harness data={profile()} />);
    const strip = headline();
    expect(strip).toHaveTextContent('This season · Tuesday Putts');
    expect(within(strip).getByText('75.0%')).toBeInTheDocument();
    expect(within(strip).getByText('Career 56.3%')).toBeInTheDocument();
    expect(within(strip).getByText('20 ft make')).toBeInTheDocument();
    expect(within(strip).getByText('80.0%')).toBeInTheDocument();
    expect(within(strip).getByText('Career 75.0%')).toBeInTheDocument();
    expect(within(strip).getByText('Career 6')).toBeInTheDocument();
    // Points per frame are not combined across leagues.
    expect(within(strip).getByText('Career: not combined')).toBeInTheDocument();
  });

  it('switches the headline league with the picker when 2+ leagues are current', async () => {
    const user = userEvent.setup();
    render(<Harness data={profile()} />);
    await user.click(screen.getByRole('combobox', { name: 'Current league' }));
    await user.click(screen.getByRole('option', { name: 'Thursday Doubles' }));
    expect(headline()).toHaveTextContent('This season · Thursday Doubles');
    expect(within(headline()).getByText('33.3%')).toBeInTheDocument();
  });

  it('defaults to the current league with an ongoing event over an older completed one', () => {
    const upcoming = league({
      leagueId: 'l4',
      leagueName: 'Spring League',
      eventsPlayed: 0,
      totalWins: 0,
      totalLosses: 0,
      perFrameAverage: null,
      firstEventDate: null,
      latestEventDate: null,
    });
    render(
      <Harness
        data={profile({
          leagues: [tuesday, upcoming, past],
          ongoingEvents: [
            {
              eventId: 'next',
              eventDate: '2026-12-17',
              leagueId: 'l4',
              leagueName: 'Spring League',
              eventLocation: null,
              eventStatus: 'pre-bracket',
              pool: null,
              teammateId: null,
              teammateName: null,
              teammates: [],
              seed: null,
            },
          ],
        })}
      />
    );
    expect(headline()).toHaveTextContent('This season · Spring League');
  });

  it('breaks headline date ties by league name', () => {
    render(<Harness data={profile({ leagues: [tuesday, { ...thursday, latestEventDate: tuesday.latestEventDate }] })} />);
    expect(headline()).toHaveTextContent('This season · Thursday Doubles');
  });

  it('shows a dash for career win % when no matches were decided', () => {
    const undecided = { ...profile().statistics, totalWins: 0, totalLosses: 0, winRate: 0 };
    const { unmount } = render(<Harness data={profile({ statistics: undecided })} />);
    expect(within(headline()).getByText('Career –')).toBeInTheDocument();
    unmount();

    const careerOnly = render(<Harness data={profile({ statistics: undecided, leagues: [past] })} />);
    expect(within(headline()).getAllByText('–')[0]).toBeInTheDocument();
    expect(headline()).not.toHaveTextContent('0.0%');
    careerOnly.unmount();

    render(<Harness data={profile({ statistics: undecided })} initial={{ tab: 'seasons' }} />);
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows[rows.length - 1]).toHaveTextContent('Career – win');
  });

  it('honors a season param and hides the picker with one current league', () => {
    const { unmount } = render(<Harness data={profile()} initial={{ season: 'l2' }} />);
    expect(headline()).toHaveTextContent('This season · Thursday Doubles');
    unmount();

    render(<Harness data={profile({ leagues: [tuesday, past] })} />);
    expect(screen.queryByRole('combobox', { name: 'Current league' })).not.toBeInTheDocument();
  });

  it('shows career figures only when no league is current', () => {
    const data = profile({
      leagues: [{ ...past }],
      statistics: { ...profile().statistics, perFrameAverage: 1.7 },
    });
    render(<Harness data={data} />);
    const strip = headline();
    expect(within(strip).getByRole('heading')).toHaveTextContent('Career');
    expect(within(strip).getByText('56.3%')).toBeInTheDocument();
    expect(within(strip).getByText('1.700')).toBeInTheDocument();
    expect(within(strip).queryByText(/^Career /)).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText(/This season/)).not.toBeInTheDocument();
  });

  it('switches tabs with accessible tab state', async () => {
    const user = userEvent.setup();
    render(<Harness data={profile()} />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Overview', 'Seasons', 'Events']);
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');

    await user.click(screen.getByRole('tab', { name: 'Seasons' }));
    expect(screen.getByRole('tab', { name: 'Seasons' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Seasons and leagues' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Recent events' })).not.toBeInTheDocument();
  });

  it('lists played leagues newest first with a career row on Seasons', () => {
    render(<Harness data={profile()} initial={{ tab: 'seasons' }} />);
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(5);
    expect(rows[1]).toHaveTextContent('Tuesday Putts');
    expect(rows[1]).toHaveTextContent('Current season');
    expect(rows[1]).toHaveTextContent('6–2');
    expect(rows[3]).toHaveTextContent('Winter Indoor 2025');
    expect(rows[3]).toHaveTextContent('Jan 7 – Mar 4, 2025');
    expect(rows[4]).toHaveTextContent('Career');
    expect(rows[4]).toHaveTextContent('9–7');
  });

  it('filters events by league with pressed chips', async () => {
    const user = userEvent.setup();
    render(<Harness data={profile()} initial={{ tab: 'events' }} />);
    const events = () => within(screen.getByRole('region', { name: 'Event history' })).getAllByRole('listitem');
    expect(events()).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Winter Indoor 2025' }));
    expect(screen.getByRole('button', { name: 'Winter Indoor 2025' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');
    expect(events()).toHaveLength(1);
    expect(events()[0]).toHaveTextContent('with Lee Park');
  });

  it('opens Events unfiltered from Recent events, which shows only the current league', async () => {
    const user = userEvent.setup();
    render(<Harness data={profile()} initial={{ league: 'l3' }} />);
    const recent = screen.getByRole('region', { name: 'Recent events' });
    expect(within(recent).getAllByRole('listitem')).toHaveLength(2);
    expect(recent).toHaveTextContent('2 in other leagues');

    await user.click(within(recent).getByRole('button', { name: 'All events' }));
    expect(screen.getByRole('tab', { name: 'Events' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('ticks make % for the current league, or notes under 30 putts', () => {
    render(<Harness data={profile()} />);
    const card = screen.getByRole('region', { name: 'Make % by distance' });
    expect(within(card).getByTestId('season-tick-20')).toBeInTheDocument();
    expect(within(card).getByText('This season 80.0% (36/45) · +5.0')).toBeInTheDocument();
    expect(within(card).queryByTestId('season-tick-15')).not.toBeInTheDocument();
    expect(within(card).getByText('This season: under 30 putts')).toBeInTheDocument();
  });

  it('hides the make % card when no distance qualifies', () => {
    render(<Harness data={profile({ makeRateByDistance: [] })} />);
    expect(screen.queryByRole('region', { name: 'Make % by distance' })).not.toBeInTheDocument();
  });

  it('shows an ongoing event card on Overview', () => {
    render(
      <Harness
        data={profile({
          ongoingEvents: [
            {
              eventId: 'live',
              eventDate: '2026-12-15',
              leagueId: 'l1',
              leagueName: 'Tuesday Putts',
              eventLocation: null,
              eventStatus: 'bracket',
              pool: 'A',
              teammateId: null,
              teammateName: 'Sam Ortiz & Ana Diaz',
              teammates: [{ name: 'Sam Ortiz', player_number: 7 }, { name: 'Ana Diaz', player_number: 8 }],
              seed: null,
            },
          ],
        })}
      />
    );
    const card = screen.getByRole('region', { name: 'Playing now: Tuesday Putts' });
    expect(within(card).getByRole('link', { name: 'View live event' })).toHaveAttribute('href', '/event/live/bracket');
    expect(card).toHaveTextContent('with Sam Ortiz & Ana Diaz');
    expect(within(card).getByRole('link', { name: 'Sam Ortiz' })).toHaveAttribute('href', '/player/7');
    expect(within(card).getByRole('link', { name: 'Ana Diaz' })).toHaveAttribute('href', '/player/8');
    const banner = screen.getAllByRole('link').filter((link) => link.textContent?.includes('with Sam Ortiz & Ana Diaz'));
    expect(banner).toHaveLength(1);
    expect(within(banner[0]).queryByRole('link')).not.toBeInTheDocument();
  });

  it('keeps teammate labels when an older profile response omits the teammate list', () => {
    const previous = event({ teammates: undefined });
    const data = profile({
      eventHistory: [previous],
      ongoingEvents: [{ ...previous, eventId: 'live', eventStatus: 'bracket' }],
    });
    render(<Harness data={data} />);
    for (const name of ['Recent events', 'Playing now: Tuesday Putts']) {
      const section = screen.getByRole('region', { name });
      expect(section).toHaveTextContent('with Sam Ortiz');
      expect(within(section).queryByRole('link', { name: 'Sam Ortiz' })).not.toBeInTheDocument();
    }
  });

  it('links each teammate in event history, and none for singles', () => {
    const eventHistory = [
      event({
        eventId: 'e1', teammateName: 'Sam Ortiz & Ana Diaz',
        teammates: [{ name: 'Sam Ortiz', player_number: 7 }, { name: 'Ana Diaz', player_number: 8 }],
      }),
      event({ eventId: 'e2', eventDate: '2026-12-01', teammateName: null, teammates: [] }),
    ];
    render(<Harness data={profile({ eventHistory })} initial={{ tab: 'events' }} />);
    const [team, singles] = within(screen.getByRole('region', { name: 'Event history' })).getAllByRole('listitem');
    expect(team).toHaveTextContent('with Sam Ortiz & Ana Diaz');
    const hrefs = (row: HTMLElement) => within(row).getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(hrefs(team)).toEqual(['/event/e1/bracket', '/player/7', '/player/8']);
    expect(hrefs(singles)).toEqual(['/event/e2/bracket']);
    expect(singles).not.toHaveTextContent('with');
  });
});
