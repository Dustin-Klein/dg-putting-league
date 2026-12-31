import { render, screen, within } from '@testing-library/react';
import type { MatchFact, PublicEventStats, StatLine, StatsMember } from '@/lib/types/event-stats';
import { EventStatsBody } from '../report';

const line: StatLine = { frames: 10, made: 20, points: 22, threes: 2, make_rate: 0.67, points_per_match: 11 };
const ann: StatsMember = { entry_id: 'a', player_number: 11, name: 'Ann' };
const bo: StatsMember = { entry_id: 'b', player_number: 12, name: 'Bo' };
const cy: StatsMember = { entry_id: 'c', player_number: 13, name: 'Cy' };
const fact: MatchFact = {
  match_id: 1, number: 4, side1: 'Ann & Bo', side2: 'Cy', side1_members: [ann, bo], side2_members: [cy],
  score1: 20, score2: 19, overtime: true,
};

function stats(status: 'bracket' | 'completed', overtime: MatchFact[] = [fact]): PublicEventStats {
  const team = { seed: 1, placement: status === 'completed' ? 1 : null, wins: 1, losses: 0, status: status === 'bracket' ? 'in' as const : null, lane: null, line };
  return {
    event: {
      id: 'e', league_id: 'l', league_name: 'League', event_date: '2026-11-20', location: null, status, bonus_point_enabled: true,
      frames_per_match: 5, team_size: 2, handicap_enabled: false, putt_distance_ft: 25, putt_counts_reliable: true, link_type: null,
    },
    parent: null,
    child: null,
    progress: { completed: 1, in_progress: 0, total: 1 },
    counts: { players: 3, teams: 2, matches: 1 },
    zones: [],
    field: line,
    close_matches: 1,
    overtime_matches: 1,
    season: null,
    standings: [{ ...team, team_id: 'A', members: [ann, bo] }, { ...team, team_id: 'B', members: [cy] }],
    players: [ann, bo, cy].map((m) => ({
      ...m, zone: null, distance_ft: 25, team_id: null, line, matches: 1, best_match: 11, small_sample: false, zone_moved: false, season: null,
    })),
    zone_groups: [{
      zone: null, distance_ft: 25, off_nominal: false, players: 3, line, mix: [0, 1, 2, 3],
      best: { name: 'Ann', player_number: 11, make_rate: 0.67 },
    }],
    matches: { completed: 1, margins: [{ margin: 1, count: 1 }], closest: fact, highest: fact, overtime },
    generated_at: 'now',
  };
}

const hrefs = (el: HTMLElement) => within(el).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);
const [A, B, C] = [['Ann', '/player/11'], ['Bo', '/player/12'], ['Cy', '/player/13']];

it.each([['bracket', 'Standings so far'], ['completed', 'Standings']] as const)('links every name in the report of a %s event', (status, standings) => {
  render(<EventStatsBody stats={stats(status)} />);
  // The phone list and the desktop table are both in the DOM.
  expect(hrefs(screen.getByRole('region', { name: 'Players' }))).toEqual([A, B, C, A, B, C]);
  expect(hrefs(screen.getByRole('region', { name: standings }))).toEqual([A, B, C, A, B, C]);
  expect(hrefs(screen.getByRole('region', { name: 'Putts mix' }))).toEqual([A]);
  // Closest, highest-scoring, then overtime.
  const matches = screen.getByRole('region', { name: 'Matches' });
  expect(hrefs(matches)).toEqual([A, B, C, A, B, C, A, B, C]);
  expect(within(matches).getByRole('listitem')).toHaveTextContent('M4 · Ann & Bo vs Cy20–19');
});

it('shows a side without players as text', () => {
  render(<EventStatsBody stats={stats('completed', [{ ...fact, side2: 'TBD', side2_members: [] }])} />);
  const item = within(screen.getByRole('region', { name: 'Matches' })).getByRole('listitem');
  expect(item).toHaveTextContent('Ann & Bo vs TBD');
  expect(hrefs(item)).toEqual([A, B]);
});

it('shows the side labels as text when an older API response has no match members', () => {
  const report = stats('bracket');
  const old: Partial<MatchFact> = { ...fact };
  delete old.side1_members;
  delete old.side2_members;
  const oldFact = old as MatchFact;
  report.matches = { ...report.matches, closest: oldFact, highest: oldFact, overtime: [oldFact] };
  render(<EventStatsBody stats={report} />);
  const matches = screen.getByRole('region', { name: 'Matches' });
  expect(within(matches).getAllByText(/Ann & Bo/)).toHaveLength(3);
  expect(within(matches).getByRole('listitem')).toHaveTextContent('M4 · Ann & Bo vs Cy20–19');
  expect(within(matches).queryByRole('link')).not.toBeInTheDocument();
});
