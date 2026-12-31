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

  const respond = (bracketJson: unknown, payouts: { ok: boolean; status: number; body: unknown }) => {
    global.fetch = jest.fn(async (url: string) => url.endsWith('/bracket')
      ? { ok: true, status: 200, json: async () => bracketJson }
      : { ok: payouts.ok, status: payouts.status, json: async () => payouts.body }) as unknown as typeof fetch;
  };

  it('shows a two-team double elimination as a decided final, without payouts when there is no entry fee', async () => {
    respond({
      ...bracket,
      bracket: {
        ...bracket.bracket,
        groups: [{ id: 1, number: 1 }],
        rounds: [{ id: 11, group_id: 1, number: 1 }],
        matches: [bracket.bracket.matches[0]],
      },
      participantTeamMap: { 1: team(1), 4: team(4) },
    }, { ok: true, status: 200, body: null });

    render(<ResultsDisplay eventId="event-1" />);

    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1).map((row) => row.textContent);
    expect(rows).toEqual([
      expect.stringMatching(/1st.*Seed 4.*Final Winner$/),
      expect.stringMatching(/2nd.*Seed 1.*Final$/),
    ]);
    expect(screen.queryByRole('columnheader', { name: 'Payout' })).not.toBeInTheDocument();
  });

  it('links each player on the podium and in the results table', async () => {
    const member = (slot: number, full_name: string, player_number: number | null) => ({
      event_player_id: `ep-${full_name}`, slot, event_player: { pool: null, player: { full_name, player_number } },
    });
    respond({
      ...bracket,
      participantTeamMap: {
        ...bracket.participantTeamMap,
        2: { ...team(2), team_members: [member(2, 'Pat', 7), member(1, 'Sam', 184)] },
        4: { ...team(4), team_members: [member(1, 'Lee', null)] },
      },
    }, { ok: true, status: 200, body: null });

    render(<ResultsDisplay eventId="event-1" />);

    const podium = await screen.findByRole('region', { name: 'Podium' });
    expect(podium).toHaveTextContent('Sam & Pat');
    expect(podium).toHaveTextContent('Team 1');
    for (const area of [podium, screen.getByRole('table')]) {
      expect(within(area).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]))
        .toEqual([['Sam', '/player/184'], ['Pat', '/player/7']]);
      expect(within(area).getByText(/Lee/)).toBeInTheDocument();
    }
  });

  it('shows the stored places of an event completed under an earlier ranking', async () => {
    respond({
      ...bracket,
      storedPlacements: [{ teamId: 'team-3', placement: 2 }, { teamId: 'team-1', placement: 1 }],
    }, {
      ok: true,
      status: 200,
      body: { payouts: [{ place: 1, amount: 30 }, { place: 2, amount: 10 }] },
    });

    render(<ResultsDisplay eventId="event-1" />);

    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1).map((row) => row.textContent);
    expect(rows).toEqual([
      expect.stringMatching(/1st.*Seed 1.*Still in the bracket.*\$30\.00/),
      expect.stringMatching(/2nd.*Seed 3.*Still in the bracket.*\$10\.00/),
    ]);
  });

  it('shows unbeaten teams in the paid places when the night ended undecided', async () => {
    respond(bracket, {
      ok: true,
      status: 200,
      body: { payouts: [{ place: 1, amount: 30 }, { place: 2, amount: 10 }] },
    });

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
