import { render } from '@testing-library/react';
import { LaneBasket } from '../lane-basket';

it.each([['Lane 12', '12'], ['Putting green', 'Putting green']])('puts "%s" on its plate as "%s"', (label, plate) => {
  const { container } = render(<LaneBasket label={label} />);
  expect(container.querySelector('text')).toHaveTextContent(plate);
  expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
});
