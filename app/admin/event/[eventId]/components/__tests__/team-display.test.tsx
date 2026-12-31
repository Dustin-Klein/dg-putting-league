import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TeamDisplay } from '../team-display';
import type { EventWithDetails } from '@/lib/types/event';

jest.mock('../substitute-dialog', () => ({
  SubstituteDialog: ({ open }: { open: boolean }) => (open ? <div role="dialog" /> : null),
}));

const member = (slot: number, full_name: string, player_number: number | null) => ({
  event_player_id: `ep-${slot}`,
  slot,
  event_player: { id: `ep-${slot}`, pool: null, pfa_score: 2, scoring_method: 'pfa', player: { full_name, player_number } },
});

const event = {
  id: 'event-1',
  status: 'bracket',
  team_size: 3,
  team_assignment: 'random',
  teams: [{
    id: 'team-1',
    seed: 1,
    team_members: [member(1, 'Sam', 184), member(2, 'Pat', 7), member(3, 'Lee', null)],
    substitutions: [{ in_event_player_id: 'ep-2', out_player_name: 'Kim' }],
  }],
} as unknown as EventWithDetails;

it('links each team member, including a substitute, to their page', () => {
  render(<TeamDisplay event={event} />);
  expect(screen.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]))
    .toEqual([['Sam', '/player/184'], ['Pat', '/player/7']]);
  expect(screen.getByText('Lee')).toBeInTheDocument();
  expect(screen.getByTitle('Kim → Pat')).toBeInTheDocument();
});

it('still opens the substitute dialog', async () => {
  render(<TeamDisplay event={event} isAdmin />);
  await userEvent.click(screen.getByRole('button', { name: 'Substitute a player on seed 1' }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('keeps every player link and substitute action in seed order across groups of ten teams', async () => {
  const teams = Array.from({ length: 16 }, (_, i) => ({
    ...event.teams![0],
    id: `team-${i + 1}`,
    seed: i + 1,
    team_members: [member(1, `First ${i}`, 2 * i + 1), member(2, `Second ${i}`, 2 * i + 2)],
  }));
  render(<TeamDisplay event={{ ...event, team_size: 2, teams } as unknown as EventWithDetails} isAdmin />);
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href')))
    .toEqual(Array.from({ length: 32 }, (_, i) => `/player/${i + 1}`));
  await userEvent.click(screen.getByRole('button', { name: 'Substitute a player on seed 11' }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});
