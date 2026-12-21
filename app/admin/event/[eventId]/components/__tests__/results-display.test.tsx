import { render, screen, within } from '@testing-library/react';
import { ResultsDisplay } from '../results-display';

function team(seed: number) {
  return { id: `team-${seed}`, event_id: 'event-1', seed, pool_combo: `Team ${seed}`, created_at: '', team_members: [] };
}

/** Four teams, double elimination: both winners semifinals played, nothing else. */
const bracket = {
  bracket: {
    stage: { id: 1, type: 'double_elimination' },
    groups: [{ id: 1, number: 1 }, { id: 2, number: 2 }, { id: 3, number: 3 }],
    rounds: [
      { id: 11, group_id: 1, number: 1 },
      { id: 12, group_id: 1, number: 2 },
      { id: 21, group_id: 2, number: 1 },
      { id: 31, group_id: 3, number: 1 },
    ],
    matches: [
      { id: 1, round_id: 11, status: 4, opponent1: { id: 1, result: 'loss' }, opponent2: { id: 4, result: 'win' } },
      { id: 2, round_id: 11, status: 4, opponent1: { id: 2, result: 'win' }, opponent2: { id: 3, result: 'loss' } },
      { id: 3, round_id: 12, status: 2, opponent1: { id: 4 }, opponent2: { id: 2 } },
      { id: 4, round_id: 21, status: 2, opponent1: { id: 1 }, opponent2: { id: 3 } },
      { id: 5, round_id: 31, status: 0, opponent1: { id: null }, opponent2: { id: null } },
    ],
    participants: [],
  },
  participantTeamMap: { 1: team(1), 2: team(2), 3: team(3), 4: team(4) },
};

describe('ResultsDisplay', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });

  it('shows unbeaten teams in the paid places when the night ended undecided', async () => {
    global.fetch = jest.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => url.endsWith('/bracket')
        ? bracket
        : { payouts: [{ place: 1, amount: 30 }, { place: 2, amount: 10 }] },
    })) as unknown as typeof fetch;

    render(<ResultsDisplay eventId="event-1" />);

    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1).map((row) => row.textContent);
    expect(rows).toEqual([
      expect.stringMatching(/1st.*Seed 2.*Still in the bracket.*\$30\.00/),
      expect.stringMatching(/2nd.*Seed 4.*Still in the bracket.*\$10\.00/),
      expect.stringMatching(/3rd.*Seed 1.*Still in the bracket/),
      expect.stringMatching(/4th.*Seed 3.*Still in the bracket/),
    ]);
  });
});
