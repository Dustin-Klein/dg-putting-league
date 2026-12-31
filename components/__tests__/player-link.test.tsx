import { fireEvent, render, screen } from '@testing-library/react';
import { PlayerLink, PlayerNames } from '../player-link';

it('links the name without triggering what is around it', () => {
  const onClick = jest.fn();
  render(<div onClick={onClick}><PlayerLink playerNumber={184}>Sam Chains</PlayerLink></div>);
  const link = screen.getByRole('link', { name: 'Sam Chains' });
  expect(link).toHaveAttribute('href', '/player/184');
  expect(link).toHaveAttribute('draggable', 'false');
  fireEvent.click(link);
  expect(onClick).not.toHaveBeenCalled();
});

it('links each name and leaves one without a number as text', () => {
  const { container } = render(
    <PlayerNames players={[{ name: 'Sam', player_number: 184 }, { name: 'Pat', player_number: null }, { name: 'Lee', player_number: 7 }]} />
  );
  expect(container).toHaveTextContent('Sam & Pat & Lee');
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/player/184', '/player/7']);
});
