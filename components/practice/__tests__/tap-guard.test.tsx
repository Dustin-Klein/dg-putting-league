import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TapGuard } from '../tap-guard';

const onClick = jest.fn();
beforeEach(() => {
  onClick.mockReset();
  render(<TapGuard><button onClick={onClick}>Finish session</button></TapGuard>);
});

it('ignores taps on a new button until a double tap has passed', async () => {
  const button = screen.getByRole('button');
  fireEvent.click(button, { detail: 1 });
  fireEvent.click(button, { detail: 2 });
  expect(onClick).not.toHaveBeenCalled();
  await waitFor(() => {
    fireEvent.click(button, { detail: 1 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

it('accepts the keyboard immediately', async () => {
  const user = userEvent.setup();
  await user.tab();
  expect(screen.getByRole('button')).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(onClick).toHaveBeenCalledTimes(1);
});
