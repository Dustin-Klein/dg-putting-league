import { render, screen, within } from '@testing-library/react';
import { PressureGrid } from '../pressure-grid';

it('shows every putt in a labelled table with distance and round totals', () => {
  const sets = '101111100101011101'.split('').map((made, index) => (
    { distanceFt: [15, 25, 20][index % 3], attempts: 1, makes: Number(made) }
  ));
  render(<PressureGrid sets={sets} />);

  const table = screen.getByRole('table', { name: /Round by round/ });
  expect(within(table).getAllByRole('columnheader').map(header => header.textContent)).toEqual([
    'Distance', 'Round 1', 'Round 2', 'Round 3', 'Round 4', 'Round 5', 'Round 6', 'Made',
  ]);
  expect(within(table).getAllByRole('row').slice(1).map(row => Array.from(row.children, cell => cell.textContent))).toEqual([
    ['15 ft', 'Made', 'Made', 'Made', 'Made', 'Missed', 'Made', '5/6'],
    ['25 ft', 'Missed', 'Made', 'Missed', 'Missed', 'Made', 'Missed', '2/6'],
    ['20 ft', 'Made', 'Made', 'Missed', 'Made', 'Made', 'Made', '5/6'],
    ['Points', '2', '3', '1', '2', '2', '2', '12'],
  ]);
  expect(within(table).getAllByRole('rowheader')).toHaveLength(4);
  expect(screen.getByText('Round 2', { selector: 'p' })).toBeInTheDocument();
  expect(screen.getByText('Needs work, 2 of 6')).toBeInTheDocument();
});
