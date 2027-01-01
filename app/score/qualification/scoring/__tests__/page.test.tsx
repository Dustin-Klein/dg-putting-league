import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QualificationScoringPage, { clearSentLocalScores } from '../page';

const push = jest.fn();
const toast = jest.fn();
const replace = jest.fn();
const router = { push, replace };

jest.mock('next/navigation', () => ({
  useRouter: () => router,
}));

jest.mock('@/components/ui/use-toast', () => ({
  useToast: () => ({ toast }),
}));

const getItemMock = jest.fn<string | null, [string]>(() => null);

const sessionStorageMock = (() => {
  let store: Record<string, string> = {};

  return {
    getItem: getItemMock,
    setItem: jest.fn((key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: jest.fn((key: string) => {
      delete store[key];
    }),
    clear: () => {
      store = {};
    },
  };
})();

Object.defineProperty(window, 'sessionStorage', {
  value: sessionStorageMock,
});

function createBatchResponse() {
  return {
    event: {
      id: 'event-1',
      event_date: '2026-03-15',
      location: 'Test Venue',
      bonus_point_enabled: true,
      qualification_distance_ft: null,
      team_size: 1,
      team_assignment: 'random_pairing',
    },
    round: {
      id: 'round-1',
      frame_count: 3,
    },
    players: [
      {
        event_player_id: 'player-1',
        player_id: 'player-a',
        full_name: 'Player One',
        nickname: null,
        player_number: 12,
        frames_completed: 0,
        total_frames_required: 3,
        total_points: 0,
        is_complete: false,
        frames: [],
      },
      {
        event_player_id: 'player-2',
        player_id: 'player-b',
        full_name: 'Player Two',
        nickname: null,
        player_number: 18,
        frames_completed: 1,
        total_frames_required: 3,
        total_points: 2,
        is_complete: false,
        frames: [
          {
            id: 'frame-1-player-2',
            frame_number: 1,
            putts_made: 2,
            points_earned: 2,
          },
        ],
      },
    ],
  };
}

describe('QualificationScoringPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    sessionStorageMock.clear();
    getItemMock.mockImplementation((key: string): string | null => {
      if (key === 'scoring_access_code') {
        return 'code-123';
      }

      if (key === 'qualification_selected_players') {
        return JSON.stringify(['player-1', 'player-2']);
      }

      return null;
    });
  });

  it.each([
    ['no code is remembered', null, '["player-1"]', '/score'],
    ['no players were picked', 'code-123', null, '/score/qualification'],
    ['the picked list is empty', 'code-123', '[]', '/score/qualification'],
    ['the picked list is unreadable', 'code-123', 'not json', '/score/qualification'],
  ])('replaces itself when %s', (_name, code, selected, destination) => {
    getItemMock.mockImplementation((key: string): string | null =>
      key === 'scoring_access_code' ? code : key === 'qualification_selected_players' ? selected : null
    );
    render(<QualificationScoringPage />);

    expect(replace).toHaveBeenCalledWith(destination);
    expect(push).not.toHaveBeenCalled();
  });

  it('advances through scoring and opens the review page after all frames are complete', async () => {
    const reviewBatchResponse = {
      event: {
        id: 'event-1',
        event_date: '2026-03-15',
        location: 'Test Venue',
        bonus_point_enabled: true,
        qualification_distance_ft: null,
        team_size: 1,
        team_assignment: 'random_pairing',
      },
      round: {
        id: 'round-1',
        frame_count: 1,
      },
      players: [
        {
          event_player_id: 'player-1',
          player_id: 'player-a',
          full_name: 'Player One',
          nickname: null,
          player_number: 12,
          frames_completed: 0,
          total_frames_required: 1,
          total_points: 0,
          is_complete: false,
          frames: [],
        },
        {
          event_player_id: 'player-2',
          player_id: 'player-b',
          full_name: 'Player Two',
          nickname: null,
          player_number: 18,
          frames_completed: 0,
          total_frames_required: 1,
          total_points: 0,
          is_complete: false,
          frames: [],
        },
      ],
    };

    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url === '/api/score/qualification/batch') {
        return {
          ok: true,
          json: async () => reviewBatchResponse,
        };
      }

      if (url === '/api/score/qualification/frames') {
        return {
          ok: true,
          json: async () => ({
            results: [
              {
                frames: [{ id: 'frame-1-player-1', frame_number: 1, putts_made: 3, points_earned: 4 }],
                player: {
                  event_player_id: 'player-1',
                  player_id: 'player-a',
                  full_name: 'Player One',
                  nickname: null,
                  player_number: 12,
                  frames_completed: 1,
                  total_frames_required: 1,
                  total_points: 4,
                  is_complete: true,
                },
              },
              {
                frames: [{ id: 'frame-1-player-2', frame_number: 1, putts_made: 2, points_earned: 2 }],
                player: {
                  event_player_id: 'player-2',
                  player_id: 'player-b',
                  full_name: 'Player Two',
                  nickname: null,
                  player_number: 18,
                  frames_completed: 1,
                  total_frames_required: 1,
                  total_points: 2,
                  is_complete: true,
                },
              },
            ],
          }),
        };
      }

      throw new Error(`Unexpected fetch: ${url}`);
    });

    global.fetch = fetchMock as unknown as typeof fetch;

    const user = userEvent.setup();
    render(<QualificationScoringPage />);

    expect(await screen.findByText('1 / 1')).toBeInTheDocument();

    const oneButtons = screen.getAllByRole('radio', { name: /^1 putts made/ });
    await user.click(oneButtons[0]);
    await user.click(oneButtons[1]);
    await user.click(screen.getByRole('button', { name: /review/i }));

    await waitFor(() => {
      expect(screen.getByText('Review scores')).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /submit scores/i })).toBeInTheDocument();
    expect(screen.getByTitle('Edit frame 1')).toBeInTheDocument();
    expect(screen.getByText('Scores set seeds.')).toBeInTheDocument();
    expect(screen.queryByText(/pool/i)).not.toBeInTheDocument();

    // Both players' scores went in one request.
    const saves = fetchMock.mock.calls.filter(([url]) => String(url) === '/api/score/qualification/frames');
    expect(saves).toHaveLength(1);
    expect(JSON.parse(String((saves[0] as unknown as [string, RequestInit])[1].body))).toEqual({
      access_code: 'code-123',
      frame_number: 1,
      qualification_distance_ft: null,
      scores: [
        { event_player_id: 'player-1', putts_made: 1 },
        { event_player_id: 'player-2', putts_made: 1 },
      ],
    });
  });

  it('renders persisted scores for selected players on the active frame', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => createBatchResponse(),
    }));

    global.fetch = fetchMock as unknown as typeof fetch;

    render(<QualificationScoringPage />);

    expect(await screen.findByText('1 / 3')).toBeInTheDocument();
    expect(screen.getByText('#18')).toBeInTheDocument();
    expect(screen.getAllByRole('radio', { name: /^2 putts made/, checked: true })).toHaveLength(1);
  });

  it('clears an unsaved score when its selected button is tapped again', async () => {
    const user = userEvent.setup();
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => createBatchResponse(),
    })) as unknown as typeof fetch;

    render(<QualificationScoringPage />);

    const group = await screen.findByRole('radiogroup', { name: /putts made by player one/i });
    const twoPutts = within(group).getByRole('radio', { name: /^2 putts made/ });

    await user.click(twoPutts);
    expect(twoPutts).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Frame 1 complete')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /next frame/i })).toBeEnabled();

    await user.click(twoPutts);
    expect(within(group).queryByRole('radio', { checked: true })).toBeNull();
    expect(screen.getByText('Enter scores for all selected players to continue')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /next frame/i })).toBeDisabled();
  });

  it('renders persisted scores as steppers in David scoring', async () => {
    localStorage.setItem('scoring_mode', 'david');
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => createBatchResponse(),
    })) as unknown as typeof fetch;

    try {
      render(<QualificationScoringPage />);

      expect(await screen.findByText('1 / 3')).toBeInTheDocument();
      expect(screen.queryByRole('radio')).not.toBeInTheDocument();
      expect(screen.getAllByRole('status').map((el) => el.textContent)).toContain('2 points');
      expect(screen.getByRole('button', { name: 'Scoring settings, David scoring on' })).toBeInTheDocument();
    } finally {
      localStorage.clear();
    }
  });

  it('returns to scoring when editing a frame from review', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        event: {
          id: 'event-1',
          event_date: '2026-03-15',
          location: 'Test Venue',
          bonus_point_enabled: true,
          qualification_distance_ft: null,
          team_size: 1,
          team_assignment: 'random_pairing',
        },
        round: {
          id: 'round-1',
          frame_count: 1,
        },
        players: [
          {
            event_player_id: 'player-1',
            player_id: 'player-a',
            full_name: 'Player One',
            nickname: null,
            player_number: 12,
            frames_completed: 1,
            total_frames_required: 1,
            total_points: 4,
            is_complete: true,
            frames: [
              {
                id: 'frame-1-player-1',
                frame_number: 1,
                putts_made: 3,
                points_earned: 4,
              },
            ],
          },
        ],
      }),
    }));

    global.fetch = fetchMock as unknown as typeof fetch;

    const user = userEvent.setup();
    render(<QualificationScoringPage />);

    expect(await screen.findByRole('button', { name: /review/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /review/i }));

    expect(await screen.findByText('Review scores')).toBeInTheDocument();
    await user.click(screen.getByTitle('Edit frame 1'));

    expect(await screen.findByText('1 / 1')).toBeInTheDocument();
  });

  it('shows frames an admin filled or corrected mid-session and reaches review without re-entering them', async () => {
    const frame = (number: number, putts: number) => ({
      id: `frame-${number}`, frame_number: number, putts_made: putts, points_earned: putts === 3 ? 4 : putts,
    });
    const batch = createBatchResponse();
    const player = { ...batch.players[0], frames_completed: 1, total_points: 1 };
    let recorded = [frame(1, 1)];
    const saves: Array<{ frame_number: number; scores: unknown[] }> = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/score/qualification/batch') {
        return { ok: true, json: async () => ({ ...batch, players: [{ ...player, frames: recorded }] }) };
      }
      const body = JSON.parse(String(init?.body));
      saves.push(body);
      // Meanwhile an admin corrected frame 1 and filled frame 3.
      recorded = [frame(1, 2), frame(2, body.scores[0].putts_made), frame(3, 3)];
      return {
        ok: true,
        json: async () => ({
          results: [{
            frame: recorded[1],
            frames: recorded,
            player: { ...player, frames_completed: 3, total_points: 7, is_complete: true },
          }],
        }),
      };
    }) as unknown as typeof fetch;

    const user = userEvent.setup();
    render(<QualificationScoringPage />);
    expect(await screen.findByText('2 / 3')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /^1 putts made/ }));
    await user.click(screen.getByRole('button', { name: /next frame/i }));

    expect(await screen.findByText('3 / 3')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^3 putts made/ })).toBeChecked();
    const card = screen.getByRole('region', { name: 'Player One' });
    expect(within(card).getByText('7')).toBeInTheDocument();
    expect(within(card).getByText('F1')).toHaveTextContent('F1 2');
    expect(within(card).getByText('F2')).toHaveTextContent('F2 1');

    await user.click(screen.getByRole('button', { name: /review/i }));
    expect(await screen.findByText('Review scores')).toBeInTheDocument();
    const cells = within(screen.getByRole('row', { name: /player one/i })).getAllByRole('cell');
    expect(cells.map((cell) => cell.textContent)).toEqual(['2', '1', '4', '7']);
    expect(saves).toEqual([
      expect.objectContaining({ frame_number: 2, scores: [{ event_player_id: 'player-1', putts_made: 1 }] }),
    ]);
  });

  it('preserves newer local scores when clearing saved frame entries', () => {
    const previousScores = new Map([
      ['player-1:1', 2],
      ['player-2:1', 1],
    ]);
    const sentScoresByKey = new Map([
      ['player-1:1', 1],
      ['player-2:1', 1],
    ]);

    const nextScores = clearSentLocalScores(previousScores, sentScoresByKey);

    expect(nextScores.get('player-1:1')).toBe(2);
    expect(nextScores.has('player-2:1')).toBe(false);
  });

  it('disables score steppers while saving', async () => {
    let resolvePlayerOneSave: (() => void) | undefined;

    const fetchMock = jest.fn((input: RequestInfo | URL) => {
      const url = String(input);

      if (url === '/api/score/qualification/batch') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            event: {
              id: 'event-1',
              event_date: '2026-03-15',
              location: 'Test Venue',
              bonus_point_enabled: true,
              qualification_distance_ft: null,
              team_size: 1,
              team_assignment: 'random_pairing',
            },
            round: {
              id: 'round-1',
              frame_count: 1,
            },
            players: [
              {
                event_player_id: 'player-1',
                player_id: 'player-a',
                full_name: 'Player One',
                nickname: null,
                player_number: 12,
                frames_completed: 0,
                total_frames_required: 1,
                total_points: 0,
                is_complete: false,
                frames: [],
              },
            ],
          }),
        });
      }

      if (url === '/api/score/qualification/frames') {
        return new Promise((resolve) => {
          resolvePlayerOneSave = () =>
            resolve({
              ok: true,
              json: async () => ({
                results: [
                  {
                    frames: [{
                      id: 'frame-1-player-1',
                      frame_number: 1,
                      putts_made: 1,
                      points_earned: 0,
                    }],
                    player: {
                      event_player_id: 'player-1',
                      player_id: 'player-a',
                      full_name: 'Player One',
                      nickname: null,
                      player_number: 12,
                      frames_completed: 1,
                      total_frames_required: 1,
                      total_points: 0,
                      is_complete: true,
                    },
                  },
                ],
              }),
            });
        });
      }

      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    global.fetch = fetchMock as unknown as typeof fetch;

    const user = userEvent.setup();
    render(<QualificationScoringPage />);

    expect(await screen.findByText('1 / 1')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /^1 putts made/ }));
    await user.click(screen.getByRole('button', { name: /review/i }));

    await waitFor(() => {
      expect(screen.getByRole('radio', { name: /^1 putts made/ })).toBeDisabled();
      expect(screen.getByRole('radio', { name: /^0 putts made/ })).toBeDisabled();
    });

    resolvePlayerOneSave?.();

    await waitFor(() => {
      expect(screen.getByText('Review scores')).toBeInTheDocument();
    });
  });

  it('shows a changed distance after a refused save and waits for the frame to be entered again', async () => {
    let distance = 27;
    let refuse = true;
    const saves: unknown[] = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/score/qualification/batch') {
        const data = createBatchResponse();
        return {
          ok: true,
          status: 200,
          json: async () => ({ ...data, event: { ...data.event, qualification_distance_ft: distance } }),
        };
      }
      saves.push(JSON.parse(String(init?.body)));
      if (!refuse) return { ok: true, status: 200, json: async () => ({ results: [] }) };
      refuse = false;
      distance = 24.5;
      return { ok: false, status: 409, json: async () => ({ error: 'The putting distance changed' }) };
    }) as unknown as typeof fetch;

    const user = userEvent.setup();
    render(<QualificationScoringPage />);
    expect(await screen.findByText('Everyone putts from 27 ft')).toBeInTheDocument();
    const group = () => screen.getByRole('radiogroup', { name: /putts made by player one/i });
    await user.click(within(group()).getByRole('radio', { name: /^1 putts made/ }));
    await user.click(screen.getByRole('button', { name: /next frame/i }));

    expect(await screen.findByText('Everyone putts from 24.5 ft')).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith({ title: 'Distance changed', description: 'The putting distance changed' });
    expect(within(group()).queryByRole('radio', { checked: true })).toBeNull();
    expect(screen.getByRole('button', { name: /next frame/i })).toBeDisabled();
    expect(saves).toEqual([expect.objectContaining({ qualification_distance_ft: 27 })]);

    await user.click(within(group()).getByRole('radio', { name: /^2 putts made/ }));
    await user.click(screen.getByRole('button', { name: /next frame/i }));
    await waitFor(() => expect(saves).toHaveLength(2));
    expect(saves[1]).toMatchObject({
      qualification_distance_ft: 24.5,
      scores: [{ event_player_id: 'player-1', putts_made: 2 }],
    });
  });
});
