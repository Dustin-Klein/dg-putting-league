import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LeagueForm } from '../LeagueForm';

it.each(['Tuesday\tPutts', 'Tuesday\u0085Putts', 'Tuesday Putts'])(
  'explains an invalid league name %j without submitting', async name => {
    const onSubmit = jest.fn(async () => {});
    render(<LeagueForm onSubmit={onSubmit} submitButtonText="Create League" />);
    fireEvent.change(screen.getByLabelText('League Name'), { target: { value: name } });
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Austin' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create League' }));

    expect(await screen.findByText('League name must be 1–255 characters without control characters.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  }
);

it('submits a valid league name', async () => {
  const onSubmit = jest.fn(async () => {});
  render(<LeagueForm onSubmit={onSubmit} submitButtonText="Create League" />);
  fireEvent.change(screen.getByLabelText('League Name'), { target: { value: 'Tuesday Putts' } });
  fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Austin' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create League' }));

  await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  expect(screen.queryByText('League name must be 1–255 characters without control characters.')).not.toBeInTheDocument();
});
