import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ActionDialog } from '../oversight-shared';

jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: jest.fn() }) }));
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));

const onSubmit = jest.fn();
const onClose = jest.fn();

beforeEach(() => jest.resetAllMocks());

function open() {
  render(
    <ActionDialog
      idPrefix="test"
      title="Delete?"
      description="Test"
      thing="league"
      submitLabel="Delete"
      onSubmit={onSubmit}
      onClose={onClose}
      onDone={jest.fn()}
      onReload={jest.fn()}
      onAccessLost={jest.fn()}
    />
  );
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'cleanup' } });
  return screen.getByRole('button', { name: 'Delete' });
}

it('sends nothing more after a success while the dialog is still on screen', async () => {
  onSubmit.mockResolvedValue(undefined);
  const submit = open();
  fireEvent.click(submit);
  // This parent never unmounts the dialog, which stands for a close that is not committed yet.
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  fireEvent.submit(submit.closest('form')!);
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

it('can be sent again after a failure', async () => {
  onSubmit.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(undefined);
  const submit = open();
  fireEvent.click(submit);
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
  expect(submit).toHaveAttribute('aria-disabled', 'false');
  fireEvent.click(submit);
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(onSubmit).toHaveBeenCalledTimes(2);
});
