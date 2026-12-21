import { fireEvent, render, screen, within } from '@testing-library/react';
import { Status } from 'brackets-model';
import type { EventWithDetails } from '@/lib/types/event';
import { MissedPlayerMenu } from '../missed-player';

jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));

let mockBracket: unknown;
jest.mock('../event-bracket-context', () => ({
  useEventBracket: () => ({ bracketData: mockBracket }),
  useRequiredEventBracket: () => ({ bracketData: mockBracket, refresh: jest.fn() }),
}));

const bracket = (status: number) => ({
  bracket: {
    groups: [{ id: 1, number: 1 }],
    rounds: [{ id: 1, group_id: 1, number: 1 }],
    matches: [{ id: 1, number: 1, group_id: 1, round_id: 1, status, opponent1: { id: 1 }, opponent2: { id: 2 } }],
  },
  participantTeamMap: { 1: { id: 't1', seed: 1 }, 2: { id: 't2', seed: 2 } },
});

const event = (overrides: Partial<EventWithDetails>) => ({
  id: 'event-1',
  team_size: 1,
  link_type: null,
  players: [],
  teams: [{ id: 't1', seed: 1, team_members: [] }, { id: 't2', seed: 2, team_members: [] }],
  ...overrides,
}) as unknown as EventWithDetails;

async function openMenu() {
  fireEvent.keyDown(screen.getByRole('button', { name: /Missed a player/ }), { key: 'Enter' });
  return screen.findByRole('menu');
}

describe('MissedPlayerMenu', () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        byes: [{ byeMatchId: 9, participantId: 1, teamId: 't1', seed: 1, open: true, closedReason: null, closesWhen: null }],
        defaultByeMatchId: 9,
        frameCount: 5,
        results: [],
      }),
    }) as unknown as typeof fetch;
  });

  it.each([Status.Ready, Status.Running])('mentions the second chance only on a main event (match status %s)', async (status) => {
    mockBracket = bracket(status);
    const { unmount } = render(<MissedPlayerMenu event={event({})} onEventChanged={jest.fn()} />);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: /Reopen registration/ }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(/second chance/i);
    unmount();

    render(<MissedPlayerMenu event={event({ link_type: 'second_chance' })} onEventChanged={jest.fn()} />);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: /Reopen registration/ }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).not.toHaveTextContent(/second chance|main event/i);
    expect(dialog).toHaveTextContent('Players, payments and zones are kept.');
  });

  it('does not offer a substituted-out player for a new team', async () => {
    mockBracket = bracket(Status.Ready);
    render(
      <MissedPlayerMenu
        event={event({ past_substitutions: [{ slot: 1, out_player_id: 'pat', out_player_name: 'Pat Out', in_event_player_id: null, reason: 'injury', created_at: '' }] })}
        onEventChanged={jest.fn()}
      />
    );
    const menu = await openMenu();
    await within(menu).findByText(/1 open bye/);
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Add a team into an open bye/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Player'), { target: { value: 'pat' } });
    expect(within(dialog).getByRole('button', { name: /Pat Out.*substituted out/ })).toBeDisabled();
  });
});
