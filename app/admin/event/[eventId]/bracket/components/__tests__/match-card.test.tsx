import { fireEvent, render, screen } from '@testing-library/react';
import { Status, type Match } from 'brackets-model';
import type { Team } from '@/lib/types/team';
import { MatchCard } from '../match-card';

const match: Match = { id: 1, stage_id: 1, group_id: 1, round_id: 1, number: 1, child_count: 0,
  status: Status.Ready, opponent1: { id: 0 }, opponent2: { id: 2 } };

beforeAll(() => {
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
});

it('shows a steady on-deck indicator in the match-number column and removes it when assigned or running', () => {
  const { container, rerender } = render(<MatchCard match={match} matchNumber={1} onDeckPosition={1} />);
  const label = screen.getByLabelText('On deck');
  expect(label.parentElement).toHaveTextContent('M1');
  expect(label).toHaveTextContent('On deck');
  rerender(<MatchCard match={match} matchNumber={1} onDeckPosition={2} />);
  expect(screen.getByLabelText('In the hole')).toHaveTextContent('In the hole');
  rerender(<MatchCard match={match} matchNumber={1} onDeckPosition={3} />);
  expect(screen.getByLabelText('Up #3')).toBeInTheDocument();
  rerender(<MatchCard match={match} matchNumber={1} onDeckPosition={5} />);
  expect(screen.getByLabelText('Up #5')).toBeInTheDocument();
  rerender(<MatchCard match={match} matchNumber={1} onDeckPosition={2} />);
  expect(container.querySelector('[data-state="on-deck"]')).toBeInTheDocument();
  expect(container.querySelector('.border-on-deck')).toBeInTheDocument();
  expect(container.querySelector('.animate-pulse-ring')).toBeNull();
  rerender(<MatchCard match={match} matchNumber={1} onDeckPosition={1} laneLabel="Lane 1" />);
  expect(screen.queryByLabelText('On deck')).toBeNull();
  expect(container.querySelector('[data-state="called"]')).toBeInTheDocument();
  expect(container.querySelector('.border-warning.animate-pulse-ring')).toBeInTheDocument();
  rerender(<MatchCard match={{ ...match, status: Status.Running }} matchNumber={1} onDeckPosition={1} />);
  expect(screen.queryByLabelText('On deck')).toBeNull();
  expect(container.querySelector('[data-state="running"]')).toHaveClass('border-success');
  rerender(<MatchCard match={match} matchNumber={1} onDeckPosition={1} isIdle />);
  expect(screen.queryByLabelText('On deck')).toBeNull();
  expect(container.querySelector('[data-state="idle"]')).toBeInTheDocument();
  expect(container.querySelector('.border-destructive.animate-pulse-ring-fast')).toBeInTheDocument();
});

it('marks overtime matches between the scores once scores are shown', () => {
  const scored: Match = { ...match, status: Status.Completed,
    opponent1: { id: 0, score: 48, result: 'win' }, opponent2: { id: 2, score: 45, result: 'loss' } };
  const { rerender } = render(<MatchCard match={scored} matchNumber={1} isOvertime />);
  expect(screen.getByTitle('Overtime')).toHaveTextContent('OT');
  rerender(<MatchCard match={{ ...scored, status: Status.Running }} matchNumber={1} isOvertime />);
  expect(screen.getByTitle('Overtime')).toBeInTheDocument();
  rerender(<MatchCard match={scored} matchNumber={1} />);
  expect(screen.queryByTitle('Overtime')).toBeNull();
  rerender(<MatchCard match={match} matchNumber={1} isOvertime />);
  expect(screen.queryByTitle('Overtime')).toBeNull();
});

it.each<[string, Partial<React.ComponentProps<typeof MatchCard>>, string]>([
  ['waiting', { match: { ...match, status: Status.Waiting } }, 'border-dashed'],
  ['on-deck', { onDeckPosition: 1 }, 'border-on-deck'],
  ['called', { laneLabel: 'Lane 1' }, 'border-warning'],
  ['idle', { laneLabel: 'Lane 1', isIdle: true }, 'border-destructive'],
  ['running', { match: { ...match, status: Status.Running } }, 'border-success'],
  ['completed', { match: { ...match, status: Status.Completed } }, 'border-border'],
])('outlines your %s match and keeps its state border', (state, props, border) => {
  const { container } = render(<MatchCard match={match} matchNumber={1} mySide="opponent2" {...props} />);
  expect(container.querySelector(`[data-state="${state}"]`)).toHaveClass('outline-foreground', border);
  expect(screen.getAllByText('You')).toHaveLength(1);
});

describe('player links', () => {
  const team = (...members: [slot: number, name: string, number: number][]) => ({
    id: 'team', seed: 3, pool_combo: 'Stored name',
    team_members: members.map(([slot, full_name, player_number]) => ({
      slot, event_player: { player: { full_name, player_number } },
    })),
  }) as unknown as Team;
  const doubles = team([2, 'Pat Putter', 22], [1, 'Sam Chains', 184]);
  const hrefs = () => screen.queryAllByRole('link').map((link) => link.getAttribute('href'));

  it('links each partner in slot order', () => {
    const { container } = render(<MatchCard match={match} team1={doubles} matchNumber={1} linkPlayers />);
    expect(hrefs()).toEqual(['/player/184', '/player/22']);
    expect(container).toHaveTextContent('Sam Chains & Pat Putter');
  });

  it('opens the results from the rest of the card, not from a name', () => {
    const onClick = jest.fn();
    render(
      <MatchCard
        match={{ ...match, status: Status.Completed, opponent1: { id: 0, score: 48 } }}
        team1={doubles} matchNumber={1} linkPlayers isClickable onClick={onClick}
      />
    );
    fireEvent.click(screen.getByRole('link', { name: 'Sam Chains' }));
    expect(onClick).not.toHaveBeenCalled();
    for (const text of ['48', 'M1', '#3']) fireEvent.click(screen.getByText(text));
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it('lets zoomed-out taps through only on cards that open results', () => {
    const name = () => screen.getByRole('link', { name: 'Sam Chains' }).className;
    const { rerender } = render(<MatchCard match={match} team1={doubles} matchNumber={1} linkPlayers />);
    expect(name()).not.toContain('pointer-events-none');
    rerender(<MatchCard match={match} team1={doubles} matchNumber={1} linkPlayers isClickable />);
    expect(name()).toContain('pointer-coarse:in-data-zoomed-out:pointer-events-none');
  });

  it('shows text by default, for an open slot and for a team without members', () => {
    const { rerender } = render(<MatchCard match={match} team1={doubles} matchNumber={1} />);
    expect(screen.getByText('Stored name')).toBeInTheDocument();
    rerender(<MatchCard match={{ ...match, opponent2: null }} team1={team()} matchNumber={1} linkPlayers />);
    expect(screen.getByText('Stored name')).toBeInTheDocument();
    expect(screen.getByText('TBD')).toBeInTheDocument();
    expect(hrefs()).toEqual([]);
  });

  it('measures again when the names change', () => {
    const width = jest.spyOn(Element.prototype, 'scrollWidth', 'get')
      .mockImplementation(function (this: Element) { return (this.textContent ?? '').length; });
    const { rerender } = render(<MatchCard match={match} team1={doubles} matchNumber={1} linkPlayers />);
    const distance = () => screen.getAllByRole('link')[0].parentElement!.style.getPropertyValue('--scroll-distance');
    expect(distance()).toBe('-23px');
    rerender(<MatchCard match={match} team1={team([1, 'Sam Chains', 184])} matchNumber={1} linkPlayers />);
    expect(distance()).toBe('-10px');
    width.mockRestore();
  });
});
