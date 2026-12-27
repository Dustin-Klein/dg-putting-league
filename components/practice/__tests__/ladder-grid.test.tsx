import { render, screen, within } from '@testing-library/react';
import { LadderGrid } from '../ladder-grid';

it('shows each set at its distance with an accessible list instead of the sparse grid', () => {
  const sets = [[10, 5], [15, 4], [20, 4], [25, 2], [20, 1], [15, 0]]
    .map(([distanceFt, makes]) => ({ distanceFt, makes, attempts: 5 }));
  const { container } = render(<LadderGrid sets={sets} />);

  expect(within(screen.getByRole('list')).getAllByRole('listitem').map(item => item.textContent)).toEqual([
    'Set 1: 10 ft, 5 of 5, 5 points',
    'Set 2: 15 ft, 4 of 5, 8 points',
    'Set 3: 20 ft, 4 of 5, 12 points',
    'Set 4: 25 ft, 2 of 5, 8 points',
    'Set 5: 20 ft, 1 of 5, 3 points',
    'Set 6: 15 ft, 0 of 5, 0 points',
  ]);
  const grid = container.querySelector('.grid[aria-hidden="true"]')!;
  const cells = Array.from(grid.children, cell => cell.textContent);
  expect(Array.from({ length: 6 }, (_, row) => cells.slice(row * 7, row * 7 + 7))).toEqual([
    ['30 ft', '', '', '', '', '', ''],
    ['25 ft', '', '', '', '2/5', '', ''],
    ['20 ft', '', '', '4/5', '', '1/5', ''],
    ['15 ft', '', '4/5', '', '', '', '0/5'],
    ['10 ft', '5/5', '', '', '', '', ''],
    ['Points', '+5', '+8', '+12', '+8', '+3', '+0'],
  ]);
  expect(screen.getByText('Best set, from 20 ft')).toBeInTheDocument();
  expect(screen.getByText('Stopped the climb, 2/5')).toBeInTheDocument();
});

it('uses the singular for one point', () => {
  const sets = [1, 0, 0, 0, 0, 0].map(makes => ({ distanceFt: 10, makes, attempts: 5 }));
  render(<LadderGrid sets={sets} />);
  expect(screen.getByText('Set 1: 10 ft, 1 of 5, 1 point')).toBeInTheDocument();
});
