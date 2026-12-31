import { act, render, screen, within } from '@testing-library/react';
import { LiveEventStats } from '../live-event-stats';
import type { MyPlayer } from '@/lib/hooks/use-my-player';
import type { PlayerRow, PublicEventStats, StandingRow, StatLine } from '@/lib/types/event-stats';

let mockIdentity: Pick<MyPlayer, 'player' | 'loading'>;
jest.mock('@/lib/hooks/use-my-player', () => ({
  useMyPlayer: () => ({ ...mockIdentity, refresh: jest.fn() }),
}));

const linked = (player_number: number) => ({ player: { id: `p${player_number}`, player_number, full_name: 'Linked Name' }, loading: false });

const line = (overrides: Partial<StatLine> = {}): StatLine => ({
  frames: 20, made: 39, points: 45, threes: 6, make_rate: 0.65, points_per_match: 11.25, ...overrides,
});
const ann: PlayerRow = {
  entry_id: 'ann', player_number: 7, name: 'Ann', zone: 2, distance_ft: 27, team_id: 't1', line: line(), matches: 4,
  best_match: 14, small_sample: false, zone_moved: false,
  season: { label: 'Zone 2 (27 ft)', frames: 80, make_rate: 0.6, points_per_match: 10.5 },
};
const bo: PlayerRow = { ...ann, entry_id: 'bo', player_number: 8, name: 'Bo', season: null };
const team: StandingRow = {
  team_id: 't1', seed: 5, placement: 3, wins: 4, losses: 2, status: null, lane: null, line: line(),
  members: [ann, bo].map(({ entry_id, player_number, name }) => ({ entry_id, player_number, name })),
};

function report({ event, ...overrides }: Partial<Omit<PublicEventStats, 'event'>> & { event?: Partial<PublicEventStats['event']> } = {}): PublicEventStats {
  return {
    event: {
      id: 'e1', league_id: 'l1', league_name: 'League', event_date: '2026-12-30', location: null, status: 'completed',
      bonus_point_enabled: true, frames_per_match: 5, team_size: 2, handicap_enabled: true, putt_distance_ft: 25,
      putt_counts_reliable: true, link_type: null, ...event,
    },
    parent: null, child: null,
    progress: { completed: 1, in_progress: 0, total: 2 },
    counts: { players: 2, teams: 6, matches: 2 },
    zones: [], field: line(), close_matches: 0, overtime_matches: 0, season: null,
    standings: [team], players: [ann, bo], zone_groups: [],
    matches: { completed: 1, margins: [], closest: null, highest: null, overtime: [] },
    generated_at: '2026-12-30T00:00:00Z',
    ...overrides,
  };
}
const live = (overrides: Partial<StandingRow> = {}): StandingRow => ({ ...team, placement: null, status: 'in', ...overrides });

const section = () => within(screen.getByRole('region', { name: 'Your stats' }));
const tile = (label: string) => section().getByText(label).parentElement;

beforeEach(() => {
  mockIdentity = linked(7);
});

describe('LiveEventStats: your stats', () => {
  it('shows the linked player above the general sections', () => {
    render(<LiveEventStats initial={report()} />);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent).slice(0, 3)).toEqual(['Your stats', 'Players', 'Standings']);
    expect(section().getByRole('link', { name: 'Ann' })).toHaveAttribute('href', '/player/7');
    expect(section().getByText('Zone 2 · 27 ft')).toBeInTheDocument();
    expect(tile('Your make %')).toHaveTextContent('65.0%Season 60.0%');
    expect(tile('Your pts / match')).toHaveTextContent('11.3Season 10.5');
    expect(section().getByText('3-for-3').parentElement).toHaveTextContent('3-for-36');
    expect(section().getByText('Best match').parentElement).toHaveTextContent('Best match14');
  });

  it.each([
    ['signed out or not linked', { player: null, loading: false }],
    ['still loading', { player: null, loading: true }],
    ['not in this event', linked(99)],
  ])('is hidden when the viewer is %s', (_, identity) => {
    mockIdentity = identity;
    render(<LiveEventStats initial={report()} />);
    expect(screen.queryByText('Your stats')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Players' })).toBeInTheDocument();
  });

  it('stays while the linked player reloads', () => {
    mockIdentity = { ...linked(7), loading: true };
    render(<LiveEventStats initial={report()} />);
    expect(screen.getByRole('region', { name: 'Your stats' })).toBeInTheDocument();
  });

  it('labels the final place and W–L as the team’s and links the partner', () => {
    render(<LiveEventStats initial={report()} />);
    const boLink = section().getByRole('link', { name: 'Bo' });
    expect(boLink).toHaveAttribute('href', '/player/8');
    expect(boLink.parentElement).toHaveTextContent('Your team: you and Bo');
    expect(tile('Team place')).toHaveTextContent('3rdof 6 teams');
    expect(tile('Team W–L')).toHaveTextContent('4–2');
  });

  it('lists and links every teammate on a larger team', () => {
    const members = [...team.members, { entry_id: 'cy', player_number: 9, name: 'Cy' }];
    render(<LiveEventStats initial={report({ event: { team_size: 3 }, standings: [{ ...team, members }] })} />);
    const boLink = section().getByRole('link', { name: 'Bo' });
    const cyLink = section().getByRole('link', { name: 'Cy' });
    expect(boLink).toHaveAttribute('href', '/player/8');
    expect(cyLink).toHaveAttribute('href', '/player/9');
    expect(boLink.parentElement).toHaveTextContent('Your team: you, Bo, and Cy');
  });

  it('shows the seed and live status during the bracket', () => {
    render(<LiveEventStats initial={report({ event: { status: 'bracket' }, standings: [live({ status: 'playing', lane: 'Lane 3' })] })} />);
    expect(tile('Team seed')).toHaveTextContent('5of 6 teams');
    expect(section().getByText('Playing · Lane 3')).toBeInTheDocument();
    expect(section().queryByText('Team place')).not.toBeInTheDocument();
  });

  it('does not mention a team in singles', () => {
    render(<LiveEventStats initial={report({
      event: { team_size: 1, handicap_enabled: false },
      players: [{ ...ann, zone: null }],
      standings: [{ ...team, members: team.members.slice(0, 1) }],
    })} />);
    expect(tile('Place')).toHaveTextContent('3rdof 6 players');
    expect(tile('W–L')).toHaveTextContent('4–2');
    expect(tile('Make %')).toHaveTextContent('65.0%');
    expect(section().getByText('27 ft')).toBeInTheDocument();
    expect(section().queryByText(/team/i)).not.toBeInTheDocument();
  });

  it('explains a missing make % on imported events', () => {
    render(<LiveEventStats initial={report({
      event: { putt_counts_reliable: false },
      players: [{ ...ann, season: null, line: line({ made: null, threes: null, make_rate: null }) }],
    })} />);
    expect(tile('Your make %')).toHaveTextContent('—Imported scores: points only');
    expect(tile('Your pts / match')).toHaveTextContent('11.3');
    expect(section().queryByText('3-for-3')).not.toBeInTheDocument();
  });

  it('shows the team result for a player with no player row', () => {
    render(<LiveEventStats initial={report({ players: [bo] })} />);
    expect(section().getByRole('link', { name: 'Ann' })).toBeInTheDocument();
    expect(tile('Your make %')).toHaveTextContent('—No frames recorded');
    expect(tile('Team place')).toHaveTextContent('3rd');
  });

  it('shows frame stats for a player with no standings row', () => {
    render(<LiveEventStats initial={report({ standings: [] })} />);
    expect(tile('Your make %')).toHaveTextContent('65.0%');
    expect(section().queryByText('Team W–L')).not.toBeInTheDocument();
  });

  it('marks a small sample and a mid-event zone move', () => {
    render(<LiveEventStats initial={report({
      players: [{ ...ann, small_sample: true, zone_moved: true, best_match: null, season: null, line: line({ frames: 5 }) }],
    })} />);
    expect(tile('Your make %')).toHaveTextContent('Small sample');
    expect(section().getByText('moved mid-event')).toBeInTheDocument();
    expect(section().queryByText('Best match')).not.toBeInTheDocument();
  });

  describe('polling', () => {
    const originalFetch = global.fetch;
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => {
      jest.useRealTimers();
      global.fetch = originalFetch;
    });

    it('updates with the live report', async () => {
      const initial = report({
        event: { status: 'bracket' },
        standings: [live({ wins: 0, losses: 0 })],
        players: [{ ...ann, line: line({ frames: 0, make_rate: null, points_per_match: null }), best_match: null }],
      });
      const next = report({ event: { status: 'bracket' }, standings: [live({ wins: 1, losses: 0 })] });
      global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => next });
      render(<LiveEventStats initial={initial} />);
      expect(tile('Your make %')).toHaveTextContent('—No frames yet');

      await act(() => jest.advanceTimersByTimeAsync(30_000));

      expect(tile('Your make %')).toHaveTextContent('65.0%');
      expect(tile('Team W–L')).toHaveTextContent('1–0');
    });
  });
});
