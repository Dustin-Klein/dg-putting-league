import { render, screen } from '@testing-library/react';
import { Status, type Match } from 'brackets-model';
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
