import { render, screen, within } from '@testing-library/react';
import { EventStatsTab } from '../event-stats-tab';

jest.mock('@/components/event-stats/report', () => ({ EventStatsBody: () => null, PlayersTable: () => null }));

const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

it('links the players in each admin table and keeps older rows without numbers readable', async () => {
  const line = { frames: 0, make_rate: null, points_per_match: null };
  const sam = { entry_id: 's', player_number: 12, name: 'Sam', line };
  const lee = { entry_id: 'l', player_number: 34, name: 'Lee', line };
  const stats = {
    event: { team_size: 2, status: 'completed', handicap_enabled: true },
    children: [], warnings: [], players: [],
    entry_flags: [{ ...sam, flag: 'excluded', zone: null, distance_ft: 25 }],
    teams: [{ team_id: 't', members: [sam, lee], line }, { team_id: 'empty', members: [], line }],
    evaluations: {
      state: 'done',
      rows: [{ ...lee, player_id: 'p', zone: 2, decision: 'stay', window: { make_pct: null } }],
    },
    qualification: [lee, { entry_id: 'j', name: 'Jo' }],
    analytics: { spread: { league_player_ppf_sd: null, league_team_ppm_sd: null }, strength: {}, scatter: [] },
  };
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => stats });
  render(<EventStatsTab eventId="event" />);
  await screen.findByRole('region', { name: 'Entry flags' });
  const links = (name: string) => within(screen.getByRole('region', { name })).getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);
  const samLink = ['Sam', '/player/12'];
  const leeLink = ['Lee', '/player/34'];
  expect(links('Entry flags')).toEqual([samLink]);
  expect(links('Teams')).toEqual([samLink, leeLink, samLink, leeLink]);
  expect(links('Handicap evaluations after this event')).toEqual([leeLink]);
  expect(links('Qualification')).toEqual([leeLink]);
  expect(screen.getByText('Jo')).toBeInTheDocument();
  expect(screen.getByText('TBD')).toBeInTheDocument();
});
