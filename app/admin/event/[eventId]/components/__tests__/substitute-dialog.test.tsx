import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Status } from 'brackets-model';
import type { EventWithDetails } from '@/lib/types/event';
import type { Team } from '@/lib/types/team';
import { SubstituteDialog, substitutedOutPlayers } from '../substitute-dialog';

const mockToast = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));

let mockMatches: Array<{ id: number; status: number; opponent1: { id: number }; opponent2: { id: number } }> = [];
jest.mock('../event-bracket-context', () => ({
  useEventBracket: () => ({
    bracketData: { bracket: { matches: mockMatches }, participantTeamMap: { 1: { id: 'team-1' } } },
  }),
}));

const team = {
  id: 'team-1',
  seed: 1,
  team_members: [
    {
      event_player_id: 'entry-sam',
      slot: 1,
      event_player: { player: { full_name: 'Sam Chains' }, zone: null, putt_distance_ft: 20 },
    },
  ],
} as unknown as Team;

const event = {
  id: 'event-1',
  handicap_enabled: false,
  qualification_round_enabled: false,
  players: [{ id: 'entry-sam' }, { id: 'entry-jo' }],
} as unknown as EventWithDetails;

function mockFetch(outEntryRemoved: boolean) {
  const fetchMock = jest.fn((url: string) =>
    Promise.resolve({
      ok: true,
      json: async () => {
        if (url.startsWith('/api/players/search')) {
          return { results: [{ id: 'alex', full_name: 'Alex Basket', player_number: 7 }] };
        }
        if (url.includes('/zone-preview')) return { players: [] };
        return { inEventPlayerId: 'entry-alex', outEntryRemoved };
      },
    })
  );
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

async function pickBoth() {
  render(<SubstituteDialog event={event} team={team} teams={[team]} open onOpenChange={jest.fn()} onDone={jest.fn()} />);
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('radio', { name: /Sam Chains/ }));
  fireEvent.change(within(dialog).getByLabelText('Who goes in'), { target: { value: 'Alex' } });
  fireEvent.click(await within(dialog).findByRole('button', { name: /Alex Basket/ }));
  return dialog;
}

describe('substitutedOutPlayers', () => {
  it('covers current teams and substitutions from before a reopen, once per player', () => {
    const sub = (id: string, name: string) => ({ out_player_id: id, out_player_name: name });
    const players = substitutedOutPlayers({
      players: [{ player_id: 'a', player: { player_number: 12 } }],
      teams: [{ substitutions: [sub('a', 'Ann')] }, {}],
      past_substitutions: [sub('b', 'Bo'), sub('a', 'Ann')],
    } as unknown as EventWithDetails);
    expect(players).toEqual([
      { id: 'a', full_name: 'Ann', player_number: 12 },
      { id: 'b', full_name: 'Bo', player_number: null },
    ]);
  });
});

describe('SubstituteDialog', () => {
  beforeEach(() => {
    mockToast.mockClear();
    mockMatches = [];
  });

  it.each([
    ['no match has started', Status.Ready],
    ['the first match is being played', Status.Running],
    ['a match is finished', Status.Completed],
  ])('never claims the outgoing player has not putted when %s', async (_case, status) => {
    mockMatches = [{ id: 1, status, opponent1: { id: 1 }, opponent2: { id: 2 } }];
    mockFetch(false);
    const dialog = await pickBoth();

    expect(dialog).toHaveTextContent("If Sam putted, those frames stay on Sam's record and Alex plays with no entry fee.");
    expect(dialog).toHaveTextContent("Otherwise Alex takes over Sam's entry and payment.");
    expect(dialog).toHaveTextContent('still 2 entries toward the payout');
    expect(dialog).not.toHaveTextContent("hasn't putted");
  });

  it.each([
    [true, "Sam Chains hadn't putted, so Alex Basket took over their entry and payment."],
    [false, "Alex Basket plays in Sam Chains's place with no entry fee. Sam Chains's frames stay on their record."],
  ])('reports what the server did with the outgoing entry (removed: %s)', async (outEntryRemoved, description) => {
    const fetchMock = mockFetch(outEntryRemoved);
    const dialog = await pickBoth();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Substitute Alex for Sam' }));

    await waitFor(() => expect(mockToast).toHaveBeenCalledWith({ title: 'Alex Basket is on seed 1', description }));
    expect(fetchMock).toHaveBeenCalledWith('/api/event/event-1/teams/team-1/substitute', expect.objectContaining({ method: 'POST' }));
  });
});
