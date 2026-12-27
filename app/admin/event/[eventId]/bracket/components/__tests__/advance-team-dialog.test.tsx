import { useState } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Match, Participant } from 'brackets-model';
import { Status } from 'brackets-model';
import type { Team } from '@/lib/types/team';
import { AdvanceTeamDialog } from '../advance-team-dialog';

beforeAll(() => {
  // Radix Select relies on pointer capture and scrollIntoView, which jsdom lacks.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});

const participants = [1, 2, 3].map((id) => ({ id })) as Participant[];
const participantTeamMap = Object.fromEntries(
  [1, 2, 3].map((id) => [id, { seed: id, pool_combo: `Team ${id}` }])
) as unknown as Record<number, Team>;

const makeMatch = (id: number, top: number | null, bottom: number | null, status = Status.Waiting) =>
  ({ id, status, opponent1: { id: top }, opponent2: { id: bottom } }) as unknown as Match;

function Harness({ matches }: { matches: Match[] }) {
  const [match, setMatch] = useState<Match | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      {matches.map((m) => (
        <button key={String(m.id)} onClick={() => { setMatch(m); setOpen(true); }}>Match {String(m.id)}</button>
      ))}
      <AdvanceTeamDialog
        match={match}
        eventId="event-1"
        open={open}
        onOpenChange={setOpen}
        onAdvanceComplete={jest.fn()}
        onEditScores={jest.fn()}
        participants={participants}
        participantTeamMap={participantTeamMap}
      />
    </>
  );
}

const openMatch = (user: ReturnType<typeof userEvent.setup>, id: number) =>
  user.click(screen.getByRole('button', { name: `Match ${id}` }));

async function offeredTeams(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getAllByRole('combobox').at(-1)!);
  const teams = screen.getAllByRole('option').map((option) => option.textContent);
  await user.keyboard('{Escape}');
  return teams;
}

it('leaves out the team already in the match, in either slot, and offers it elsewhere', async () => {
  const user = userEvent.setup();
  render(<Harness matches={[makeMatch(10, 1, null), makeMatch(11, null, 1), makeMatch(12, null, null)]} />);

  for (const [id, teams] of [
    [10, ['#2 Team 2', '#3 Team 3']],
    [11, ['#2 Team 2', '#3 Team 3']],
    [12, ['#1 Team 1', '#2 Team 2', '#3 Team 3']],
  ] as const) {
    await openMatch(user, id);
    expect(await offeredTeams(user)).toEqual(teams);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
  }
});

it.each(['Cancel', 'Remove'])('forgets the chosen team when closed with %s', async (button) => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) as unknown as typeof fetch;
  const user = userEvent.setup();
  render(<Harness matches={[makeMatch(10, 1, null), makeMatch(11, 2, null)]} />);

  await openMatch(user, 10);
  await user.click(screen.getByRole('combobox'));
  await user.click(screen.getByRole('option', { name: '#2 Team 2' }));
  expect(screen.getByRole('button', { name: 'Advance Team' })).toBeEnabled();
  await user.click(screen.getByRole('button', { name: button }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  await openMatch(user, 11);
  expect(screen.getByRole('combobox')).toHaveTextContent('Select team');
  expect(screen.getByRole('button', { name: 'Advance Team' })).toBeDisabled();
});

describe('while a request is pending', () => {
  type User = ReturnType<typeof userEvent.setup>;
  const actions: [string, Match, (user: User) => Promise<void>][] = [
    ['advance', makeMatch(10, 1, null), async (user) => {
      await user.click(screen.getByRole('combobox'));
      await user.click(screen.getByRole('option', { name: '#2 Team 2' }));
      await user.click(screen.getByRole('button', { name: 'Advance Team' }));
    }],
    ['remove', makeMatch(10, 1, null), (user) => user.click(screen.getByRole('button', { name: 'Remove' }))],
    ['reset', makeMatch(10, 1, 2, Status.Completed), async (user) => {
      await user.click(screen.getByRole('button', { name: 'Reset Match Result' }));
      for (const checkbox of screen.getAllByRole('checkbox')) await user.click(checkbox);
      await user.type(screen.getByLabelText('Correction Reason'), 'Wrong winner');
      await user.click(screen.getByRole('button', { name: 'Confirm Reset' }));
    }],
  ];

  it.each(actions)('cannot be dismissed during %s, then closes on success', async (_name, match, start) => {
    let respond!: (response: unknown) => void;
    global.fetch = jest.fn(() => new Promise((resolve) => { respond = resolve; })) as unknown as typeof fetch;
    const user = userEvent.setup();
    render(<Harness matches={[match]} />);
    await openMatch(user, 10);
    await start(user);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    const cancel = screen.queryByRole('button', { name: 'Cancel' });
    if (cancel) expect(cancel).toBeDisabled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await act(async () => respond({ ok: true, json: async () => ({}) }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('can be dismissed again after the request fails', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'Nope' }) }) as unknown as typeof fetch;
    const user = userEvent.setup();
    render(<Harness matches={[makeMatch(10, 1, null)]} />);
    await openMatch(user, 10);
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Nope')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
