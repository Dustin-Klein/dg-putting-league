import { render, screen, within } from '@testing-library/react';
import { Status, type Match } from 'brackets-model';
import type { PublicMatchDetails, TeamWithPlayers } from '@/lib/types/scoring';
import { MatchResultsDialog } from '../match-results-dialog';

const match = { id: 1, number: 3, status: Status.Completed } as Match;

// Members arrive out of slot order.
function team(seed: number, members: [slot: number, name: string, playerNumber: number][]): TeamWithPlayers {
  return {
    id: `team-${seed}`,
    seed,
    pool_combo: [...members].sort((a, b) => a[0] - b[0]).map(([, name]) => name).join(' & '),
    players: members.map(([slot, name, playerNumber]) => ({
      event_player_id: `entry-${playerNumber}`,
      slot,
      pool: null,
      zone: null,
      putt_distance_ft: 20,
      player: { id: `player-${playerNumber}`, player_number: playerNumber, full_name: name, nickname: null },
    })),
  };
}

const details: PublicMatchDetails = {
  id: 1,
  event_id: 'event-1',
  round_id: 1,
  number: 3,
  status: Status.Completed,
  lane_id: null,
  opponent1: { id: 1, score: 3, result: 'win' },
  opponent2: { id: 2, score: 2, result: 'loss' },
  team_one: team(1, [[2, 'Pat Putter', 12], [1, 'Sam Chains', 11]]),
  team_two: team(2, [[1, 'Lee Lane', 21], [2, 'Max Mando', 22]]),
  frames: [{
    id: 'frame-1',
    frame_number: 1,
    is_overtime: false,
    results: [{ id: 'result-1', event_player_id: 'entry-11', putts_made: 3, points_earned: 3 }],
  }],
  bracket_frame_count: 5,
  bonus_point_enabled: true,
};

const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

async function openDialog(body: PublicMatchDetails, linkPlayers?: boolean) {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => body });
  render(<MatchResultsDialog match={match} eventId="event-1" open onOpenChange={jest.fn()} linkPlayers={linkPlayers} />);
  await screen.findByText('vs');
}

const hrefs = (element: HTMLElement) =>
  within(element).queryAllByRole('link').map((link) => link.getAttribute('href'));

it('links every player in the summary, the team dividers and the frame table', async () => {
  await openDialog(details, true);

  const table = screen.getByRole('table');
  expect(hrefs(table)).toEqual([
    '/player/11', '/player/12', '/player/11', '/player/12',
    '/player/21', '/player/22', '/player/21', '/player/22',
  ]);
  expect(within(table).getByRole('cell', { name: 'Sam Chains & Pat Putter' })).toBeInTheDocument();
  expect(hrefs(screen.getByRole('dialog')).slice(0, 4)).toEqual(['/player/11', '/player/12', '/player/21', '/player/22']);
});

it('links the summary of a match with no frames', async () => {
  await openDialog({ ...details, frames: [] }, true);
  expect(screen.getByText('No results recorded yet')).toBeInTheDocument();
  expect(hrefs(screen.getByRole('dialog'))).toEqual(['/player/11', '/player/12', '/player/21', '/player/22']);
});

it('shows the team name as text when the team has no members', async () => {
  await openDialog({ ...details, frames: [], team_two: { ...details.team_two!, players: [] } }, true);
  expect(screen.getByText('#2 Lee Lane & Max Mando')).toBeInTheDocument();
  expect(hrefs(screen.getByRole('dialog'))).toEqual(['/player/11', '/player/12']);
});

it('has no links unless asked, as on the TV', async () => {
  await openDialog(details);
  expect(screen.getByText('#1 Sam Chains & Pat Putter')).toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});
