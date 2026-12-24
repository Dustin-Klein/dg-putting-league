import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FrameWizard } from '../frame-wizard';
import { MatchStatus } from '@/lib/types/bracket';
import type { MatchInfo, ScoreState, PlayerInfo, TeamInfo, FrameInfo } from '../wizard-types';
import { MIN_PUTTS, MAX_PUTTS, needsOvertime } from '../wizard-types';

function createPlayer(overrides: Partial<PlayerInfo> = {}): PlayerInfo {
  return {
    event_player_id: 'player-1',
    slot: 1,
    pool: 'A',
    full_name: 'Player One',
    nickname: null,
    ...overrides,
  };
}

function createTeam(overrides: Partial<TeamInfo> = {}): TeamInfo {
  return {
    id: 'team-1',
    seed: 1,
    pool_combo: 'Player A & Player B',
    players: [
      createPlayer({ event_player_id: 'player-1a', slot: 1, pool: 'A', full_name: 'Player 1A' }),
      createPlayer({ event_player_id: 'player-1b', slot: 2, pool: 'B', full_name: 'Player 1B' }),
    ],
    ...overrides,
  };
}

function createMatch(overrides: Partial<MatchInfo> = {}): MatchInfo {
  return {
    id: 'match-1',
    bracket_match_id: 1,
    round_name: 'Round 1',
    status: MatchStatus.Running,
    lane_label: 'Lane 1',
    team_one: createTeam({
      id: 'team-1',
      seed: 1,
      players: [
        createPlayer({ event_player_id: 'p1a', slot: 1, pool: 'A', full_name: 'Team1 PlayerA' }),
        createPlayer({ event_player_id: 'p1b', slot: 2, pool: 'B', full_name: 'Team1 PlayerB' }),
      ],
    }),
    team_two: createTeam({
      id: 'team-2',
      seed: 2,
      pool_combo: 'Player C & Player D',
      players: [
        createPlayer({ event_player_id: 'p2a', slot: 1, pool: 'A', full_name: 'Team2 PlayerA' }),
        createPlayer({ event_player_id: 'p2b', slot: 2, pool: 'B', full_name: 'Team2 PlayerB' }),
      ],
    }),
    team_one_score: 0,
    team_two_score: 0,
    frames: [],
    ...overrides,
  };
}

function createFrame(frameNumber: number, results: FrameInfo['results'] = []): FrameInfo {
  return {
    id: `frame-${frameNumber}`,
    frame_number: frameNumber,
    is_overtime: frameNumber > 5,
    results,
  };
}

function StatefulWizard({ match, initialScores = [] }: { match: MatchInfo; initialScores?: [string, number][] }) {
  const [localScores, setLocalScores] = useState<ScoreState>(new Map(initialScores));
  return (
    <FrameWizard
      {...defaultProps}
      match={match}
      localScores={localScores}
      onScoreChange={(id, frame, putts) => setLocalScores((prev) => new Map(prev).set(`${id}-${frame}`, putts))}
      onScoreClear={(id, frame) =>
        setLocalScores((prev) => {
          const next = new Map(prev);
          next.delete(`${id}-${frame}`);
          return next;
        })
      }
    />
  );
}

const statusText = () => screen.getAllByRole('status').map((element) => element.textContent).join(' | ');

const checkedPutts = (playerName: RegExp) =>
  within(screen.getByRole('radiogroup', { name: playerName })).queryByRole('radio', { checked: true });

const defaultProps = {
  match: createMatch(),
  localScores: new Map() as ScoreState,
  bonusPointEnabled: true,
  standardFrames: 5,
  currentFrame: 1,
  error: null,
  onScoreChange: jest.fn(),
  onScoreClear: jest.fn(),
  onNextFrame: jest.fn().mockResolvedValue(undefined),
  onPrevFrame: jest.fn().mockResolvedValue(undefined),
  onGoToFrame: jest.fn().mockResolvedValue(undefined),
  onFinish: jest.fn().mockResolvedValue(undefined),
  onBack: jest.fn(),
};

describe('FrameWizard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Rendering', () => {
    it('renders frame indicator correctly', () => {
      render(<FrameWizard {...defaultProps} />);

      expect(screen.getByRole('button', { name: /go to frame 1/i })).toHaveAttribute('aria-current', 'step');
    });

    it('renders overtime frame indicator correctly', () => {
      render(<FrameWizard {...defaultProps} currentFrame={6} />);

      expect(statusText()).toMatch(/^Overtime/);
      expect(screen.getByRole('button', { name: /go to frame 6/i })).toHaveTextContent('OT1');
    });

    it('displays all players from both teams', () => {
      render(<FrameWizard {...defaultProps} />);

      expect(screen.getByText('Team1 PlayerA')).toBeInTheDocument();
      expect(screen.getByText('Team1 PlayerB')).toBeInTheDocument();
      expect(screen.getByText('Team2 PlayerA')).toBeInTheDocument();
      expect(screen.getByText('Team2 PlayerB')).toBeInTheDocument();
    });

    it('shows frame navigation dots for all standard frames', () => {
      render(<FrameWizard {...defaultProps} />);

      // Should have 5 standard frame buttons
      for (let i = 1; i <= 5; i++) {
        expect(screen.getByRole('button', { name: `Go to frame ${i}` })).toBeInTheDocument();
      }
    });

    it('shows team scores', () => {
      render(<FrameWizard {...defaultProps} />);

      // Both teams start at 0
      const scores = screen.getAllByText('0');
      expect(scores.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Putt buttons', () => {
    it('sets the score from an empty frame', async () => {
      const user = userEvent.setup();
      const onScoreChange = jest.fn();
      render(<FrameWizard {...defaultProps} onScoreChange={onScoreChange} />);

      await user.click(screen.getAllByRole('radio', { name: /^1 putts made/ })[0]);

      expect(onScoreChange).toHaveBeenCalledWith('p1a', 1, 1);
    });

    it('changes an existing score', async () => {
      const user = userEvent.setup();
      const onScoreChange = jest.fn();
      const localScores = new Map([['p1a-1', 1]]);
      render(
        <FrameWizard {...defaultProps} localScores={localScores} onScoreChange={onScoreChange} />
      );

      await user.click(screen.getAllByRole('radio', { name: /^2 putts made/ })[0]);

      expect(onScoreChange).toHaveBeenCalledWith('p1a', 1, 2);
    });

    it('can set MIN_PUTTS', async () => {
      const user = userEvent.setup();
      const onScoreChange = jest.fn();
      render(<FrameWizard {...defaultProps} onScoreChange={onScoreChange} />);

      await user.click(screen.getAllByRole('radio', { name: new RegExp(`^${MIN_PUTTS} putts made`) })[0]);

      expect(onScoreChange).toHaveBeenCalledWith('p1a', 1, MIN_PUTTS);
    });

    it('marks the current score as checked', () => {
      const localScores = new Map([['p1a-1', MAX_PUTTS]]);
      render(<FrameWizard {...defaultProps} localScores={localScores} />);

      const group = screen.getByRole('radiogroup', { name: /putts made by team1 playera/i });
      expect(within(group).getByRole('radio', { checked: true })).toHaveAccessibleName(
        new RegExp(`^${MAX_PUTTS} putts made`)
      );
    });

    it('clears an unsaved selection when tapped again', async () => {
      const user = userEvent.setup();
      render(<StatefulWizard match={createMatch()} />);
      const group = screen.getByRole('radiogroup', { name: /putts made by team1 playera/i });

      await user.click(within(group).getByRole('radio', { name: /^2 putts made/ }));
      expect(checkedPutts(/putts made by team1 playera/i)).toHaveAccessibleName(/^2 putts made/);

      await user.click(within(group).getByRole('radio', { name: /^2 putts made/ }));
      expect(checkedPutts(/putts made by team1 playera/i)).toBeNull();
    });

    it('does not clear a saved score', async () => {
      const user = userEvent.setup();
      const onScoreChange = jest.fn();
      const onScoreClear = jest.fn();
      const match = createMatch({
        frames: [createFrame(1, [{ id: 'r1', event_player_id: 'p1a', putts_made: 2, points_earned: 2 }])],
      });
      render(<FrameWizard {...defaultProps} match={match} onScoreChange={onScoreChange} onScoreClear={onScoreClear} />);

      await user.click(screen.getAllByRole('radio', { name: /^2 putts made/ })[0]);

      expect(onScoreClear).not.toHaveBeenCalled();
      expect(onScoreChange).toHaveBeenCalledWith('p1a', 1, 2);
      expect(checkedPutts(/putts made by team1 playera/i)).toHaveAccessibleName(/^2 putts made/);
    });

    it('reverts a locally changed saved score to the saved value when tapped again', async () => {
      const user = userEvent.setup();
      const match = createMatch({
        frames: [createFrame(1, [{ id: 'r1', event_player_id: 'p1a', putts_made: 2, points_earned: 2 }])],
      });
      render(<StatefulWizard match={match} />);
      const group = screen.getByRole('radiogroup', { name: /putts made by team1 playera/i });

      await user.click(within(group).getByRole('radio', { name: /^3 putts made/ }));
      expect(checkedPutts(/putts made by team1 playera/i)).toHaveAccessibleName(/^3 putts made/);

      await user.click(within(group).getByRole('radio', { name: /^3 putts made/ }));
      expect(checkedPutts(/putts made by team1 playera/i)).toHaveAccessibleName(/^2 putts made/);
    });

    it('shows the bonus on the top button only when enabled', () => {
      const { unmount } = render(<FrameWizard {...defaultProps} bonusPointEnabled={true} />);
      expect(screen.getAllByRole('radio', { name: /plus bonus point/ })).toHaveLength(4);
      expect(screen.getAllByText('+1 BONUS')).toHaveLength(4);
      unmount();

      render(<FrameWizard {...defaultProps} bonusPointEnabled={false} />);
      expect(screen.queryByRole('radio', { name: /plus bonus point/ })).not.toBeInTheDocument();
      expect(screen.queryByText('+1 BONUS')).not.toBeInTheDocument();
    });
  });

  describe('David scoring', () => {
    afterEach(() => {
      localStorage.clear();
    });

    it('shows − / + steppers for every player when the device uses David scoring', async () => {
      localStorage.setItem('scoring_mode', 'david');
      const user = userEvent.setup();
      const onScoreChange = jest.fn();
      render(<FrameWizard {...defaultProps} onScoreChange={onScoreChange} />);

      expect(screen.queryByRole('radio')).not.toBeInTheDocument();
      expect(screen.getAllByRole('group', { name: /^putts made by/i })).toHaveLength(4);

      await user.click(screen.getByRole('button', { name: 'Increase score for Team2 PlayerB' }));
      expect(onScoreChange).toHaveBeenCalledWith('p2b', 1, 1);
    });

    it('switches between one tap and steppers from the settings sheet', async () => {
      const user = userEvent.setup();
      const localScores = new Map([['p1a-1', 2]]);
      render(<FrameWizard {...defaultProps} localScores={localScores} />);
      expect(screen.getAllByRole('radiogroup')).toHaveLength(4);

      await user.click(screen.getByRole('button', { name: 'Scoring settings' }));
      await user.click(screen.getByRole('switch', { name: 'David scoring' }));
      await user.click(screen.getByRole('button', { name: 'Done' }));

      expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
      const group = screen.getByRole('group', { name: /putts made by team1 playera/i });
      expect(within(group).getByRole('status')).toHaveTextContent('2 points');
      expect(screen.getByRole('button', { name: 'Scoring settings, David scoring on' })).toBeInTheDocument();
      expect(localStorage.getItem('scoring_mode')).toBe('david');
    });

    it('selects each mode by clicking its preview card', async () => {
      const user = userEvent.setup();
      render(<FrameWizard {...defaultProps} />);
      await user.click(screen.getByRole('button', { name: 'Scoring settings' }));
      const toggle = screen.getByRole('switch', { name: 'David scoring' });
      const davidCard = screen.getByText('David scoring', { selector: 'span' });
      const tapCard = screen.getByText('One tap');

      await user.click(davidCard);
      expect(toggle).toBeChecked();
      expect(localStorage.getItem('scoring_mode')).toBe('david');
      await user.click(davidCard);
      expect(toggle).toBeChecked();

      await user.click(tapCard);
      expect(toggle).not.toBeChecked();
      await user.click(tapCard);
      expect(toggle).not.toBeChecked();

      await user.click(screen.getByRole('button', { name: 'Done' }));
      expect(screen.getAllByRole('radiogroup')).toHaveLength(4);
    });
  });

  describe('Frame navigation', () => {
    it('disables prev button on frame 1', () => {
      render(<FrameWizard {...defaultProps} currentFrame={1} />);

      expect(screen.getByRole('button', { name: /prev/i })).toBeDisabled();
    });

    it('enables prev button on frame > 1', () => {
      render(<FrameWizard {...defaultProps} currentFrame={2} />);

      expect(screen.getByRole('button', { name: /prev/i })).toBeEnabled();
    });

    it('calls onPrevFrame when clicking prev', async () => {
      const user = userEvent.setup();
      const onPrevFrame = jest.fn().mockResolvedValue(undefined);
      render(<FrameWizard {...defaultProps} currentFrame={2} onPrevFrame={onPrevFrame} />);

      await user.click(screen.getByRole('button', { name: /prev/i }));

      expect(onPrevFrame).toHaveBeenCalled();
    });

    it('disables next button when frame is incomplete', () => {
      render(<FrameWizard {...defaultProps} />);

      expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();
    });

    it('enables next button when all players have scored', () => {
      const localScores = new Map([
        ['p1a-1', 2],
        ['p1b-1', 2],
        ['p2a-1', 2],
        ['p2b-1', 2],
      ]);
      render(<FrameWizard {...defaultProps} localScores={localScores} />);

      expect(screen.getByRole('button', { name: /next/i })).toBeEnabled();
    });

    it('calls onNextFrame when clicking next', async () => {
      const user = userEvent.setup();
      const onNextFrame = jest.fn().mockResolvedValue(undefined);
      const localScores = new Map([
        ['p1a-1', 2],
        ['p1b-1', 2],
        ['p2a-1', 2],
        ['p2b-1', 2],
      ]);
      render(
        <FrameWizard {...defaultProps} localScores={localScores} onNextFrame={onNextFrame} />
      );

      await user.click(screen.getByRole('button', { name: /next/i }));

      expect(onNextFrame).toHaveBeenCalled();
    });

    it('calls onGoToFrame when clicking frame dot', async () => {
      const user = userEvent.setup();
      const onGoToFrame = jest.fn().mockResolvedValue(undefined);
      render(<FrameWizard {...defaultProps} onGoToFrame={onGoToFrame} />);

      await user.click(screen.getByRole('button', { name: /go to frame 3/i }));

      expect(onGoToFrame).toHaveBeenCalledWith(3);
    });

    it('does not call onGoToFrame when clicking current frame', async () => {
      const user = userEvent.setup();
      const onGoToFrame = jest.fn().mockResolvedValue(undefined);
      render(<FrameWizard {...defaultProps} currentFrame={3} onGoToFrame={onGoToFrame} />);

      await user.click(screen.getByRole('button', { name: /go to frame 3/i }));

      expect(onGoToFrame).not.toHaveBeenCalled();
    });
  });

  describe('Overtime detection and triggering', () => {
    it('shows overtime prompt when tied on last regular frame', () => {
      // Both teams at equal score, on frame 5 (last regular), all scores entered
      const localScores = new Map([
        ['p1a-5', 2],
        ['p1b-5', 2],
        ['p2a-5', 2],
        ['p2b-5', 2],
      ]);
      render(
        <FrameWizard
          {...defaultProps}
          currentFrame={5}
          localScores={localScores}
          match={createMatch({ team_one_score: 20, team_two_score: 20 })}
        />
      );

      expect(statusText()).toMatch(/tied – continue to overtime/i);
    });

    it('shows "Overtime" button text when tied and complete', () => {
      const localScores = new Map([
        ['p1a-5', 2],
        ['p1b-5', 2],
        ['p2a-5', 2],
        ['p2b-5', 2],
      ]);
      render(
        <FrameWizard
          {...defaultProps}
          currentFrame={5}
          localScores={localScores}
          match={createMatch({ team_one_score: 20, team_two_score: 20 })}
        />
      );

      expect(screen.getByRole('button', { name: /overtime/i })).toBeInTheDocument();
    });

    it('displays overtime notice when in overtime frame', () => {
      render(<FrameWizard {...defaultProps} currentFrame={6} />);

      expect(statusText()).toMatch(/overtime – continue until there's a winner/i);
    });

    it('shows overtime frame in navigation with OT prefix', () => {
      const match = createMatch({
        frames: [createFrame(6)],
      });
      render(<FrameWizard {...defaultProps} match={match} currentFrame={6} />);

      expect(screen.getByRole('button', { name: /go to frame 6/i })).toHaveTextContent('OT1');
    });
  });

  describe('Team score calculations', () => {
    it('calculates points correctly with bonus point', () => {
      // 3 putts = 4 points with bonus
      const localScores = new Map([
        ['p1a-1', 3],
        ['p1b-1', 3],
        ['p2a-1', 2],
        ['p2b-1', 2],
      ]);
      render(
        <FrameWizard {...defaultProps} localScores={localScores} bonusPointEnabled={true} />
      );

      // Team 1: 4+4=8 pts, Team 2: 2+2=4 pts for frame
      expect(within(screen.getByRole('region', { name: 'Team 1' })).getByText('8')).toBeInTheDocument();
      expect(within(screen.getByRole('region', { name: 'Team 2' })).getByText('4')).toBeInTheDocument();
    });

    it('calculates points correctly without bonus point', () => {
      // 3 putts = 3 points without bonus
      const localScores = new Map([
        ['p1a-1', 3],
        ['p1b-1', 3],
        ['p2a-1', 2],
        ['p2b-1', 2],
      ]);
      render(
        <FrameWizard {...defaultProps} localScores={localScores} bonusPointEnabled={false} />
      );

      // Team 1: 3+3=6 pts, Team 2: 2+2=4 pts for frame
      expect(within(screen.getByRole('region', { name: 'Team 1' })).getByText('6')).toBeInTheDocument();
      expect(within(screen.getByRole('region', { name: 'Team 2' })).getByText('4')).toBeInTheDocument();
    });

    it("shows each team's points for this frame and its total", () => {
      const localScores = new Map([['p1a-1', 3], ['p1b-1', 1]]);
      const match = createMatch({
        frames: [createFrame(1, [{ id: 'r1', event_player_id: 'p2a', putts_made: 2, points_earned: 2 }])],
      });
      render(<FrameWizard {...defaultProps} match={match} localScores={localScores} bonusPointEnabled={true} />);

      const teamOne = screen.getByRole('region', { name: 'Team 1' });
      expect(teamOne).toHaveTextContent('+5 this frame');
      expect(teamOne).toHaveTextContent('Total: 5');
      expect(screen.getByRole('region', { name: 'Team 2' })).toHaveTextContent('+2 this frame');
    });
  });

  describe('Frame completion checks', () => {
    it('shows incomplete frame message when not all players scored', () => {
      const localScores = new Map([
        ['p1a-1', 2],
        ['p1b-1', 2],
      ]);
      render(<FrameWizard {...defaultProps} localScores={localScores} />);

      expect(screen.getByText(/enter scores for all players to continue/i)).toBeInTheDocument();
    });

    it('hides incomplete frame message when all players scored', () => {
      const localScores = new Map([
        ['p1a-1', 2],
        ['p1b-1', 2],
        ['p2a-1', 2],
        ['p2b-1', 2],
      ]);
      render(<FrameWizard {...defaultProps} localScores={localScores} />);

      expect(
        screen.queryByText(/enter scores for all players to continue/i)
      ).not.toBeInTheDocument();
    });
  });

  describe('Finish match', () => {
    it('shows Review button when match can be finished', () => {
      // Not tied, on last frame, frame complete
      const localScores = new Map([
        ['p1a-5', 3],
        ['p1b-5', 3],
        ['p2a-5', 1],
        ['p2b-5', 1],
      ]);
      const match = createMatch({ team_one_score: 30, team_two_score: 20 });
      render(
        <FrameWizard
          {...defaultProps}
          match={match}
          currentFrame={5}
          localScores={localScores}
        />
      );

      expect(screen.getByRole('button', { name: /review/i })).toBeInTheDocument();
    });

    it('shows Review button in overtime when not tied', () => {
      const localScores = new Map([
        ['p1a-6', 3],
        ['p1b-6', 3],
        ['p2a-6', 1],
        ['p2b-6', 1],
      ]);
      const match = createMatch({
        team_one_score: 28,
        team_two_score: 20,
        frames: [createFrame(6)],
      });
      render(
        <FrameWizard
          {...defaultProps}
          match={match}
          currentFrame={6}
          localScores={localScores}
        />
      );

      expect(screen.getByRole('button', { name: /review/i })).toBeInTheDocument();
    });

    it('calls onFinish when clicking Review button', async () => {
      const user = userEvent.setup();
      const onFinish = jest.fn().mockResolvedValue(undefined);
      const localScores = new Map([
        ['p1a-5', 3],
        ['p1b-5', 3],
        ['p2a-5', 1],
        ['p2b-5', 1],
      ]);
      const match = createMatch({ team_one_score: 30, team_two_score: 20 });
      render(
        <FrameWizard
          {...defaultProps}
          match={match}
          currentFrame={5}
          localScores={localScores}
          onFinish={onFinish}
        />
      );

      await user.click(screen.getByRole('button', { name: /review/i }));

      expect(onFinish).toHaveBeenCalled();
    });
  });

  describe('Back navigation', () => {
    it('calls onBack when clicking Setup button', async () => {
      const user = userEvent.setup();
      const onBack = jest.fn();
      render(<FrameWizard {...defaultProps} onBack={onBack} />);

      await user.click(screen.getByRole('button', { name: /setup/i }));

      expect(onBack).toHaveBeenCalled();
    });
  });

  describe('Loading states', () => {
    it('shows loading state on navigation buttons while saving', async () => {
      const user = userEvent.setup();
      const onNextFrame = jest.fn().mockImplementation(() => new Promise(() => {}));
      const localScores = new Map([
        ['p1a-1', 2],
        ['p1b-1', 2],
        ['p2a-1', 2],
        ['p2b-1', 2],
      ]);
      render(
        <FrameWizard {...defaultProps} localScores={localScores} onNextFrame={onNextFrame} />
      );

      await user.click(screen.getByRole('button', { name: /next/i }));

      // Frame dots should be disabled during save
      const frameDots = screen.getAllByRole('button', { name: /go to frame/i });
      frameDots.forEach((dot) => {
        expect(dot).toBeDisabled();
      });
    });
  });
});

describe('needsOvertime', () => {
  const allScored = (ids: string[]) =>
    Array.from({ length: 5 }, (_, i) =>
      createFrame(i + 1, ids.map((id) => ({ id: `${id}-${i + 1}`, event_player_id: id, putts_made: 2, points_earned: 2 })))
    );

  it('counts the players actually in the match, not a fixed four', () => {
    const singles = createMatch({
      team_one: createTeam({ players: [createPlayer({ event_player_id: 's1', pool: null })] }),
      team_two: createTeam({ id: 'team-2', players: [createPlayer({ event_player_id: 's2', pool: null })] }),
      team_one_score: 10,
      team_two_score: 10,
    });
    expect(needsOvertime({ ...singles, frames: allScored(['s1', 's2']) }, 5)).toBe(true);
    expect(needsOvertime({ ...singles, frames: allScored(['s1']) }, 5)).toBe(false);

    const doubles = createMatch({ team_one_score: 20, team_two_score: 20 });
    expect(needsOvertime({ ...doubles, frames: allScored(['p1a', 'p1b', 'p2a', 'p2b']) }, 5)).toBe(true);
  });

  it('renders players without a pool label when the event has no pools', () => {
    render(
      <FrameWizard
        {...defaultProps}
        match={createMatch({
          team_one: createTeam({ players: [createPlayer({ event_player_id: 's1', full_name: 'Solo One', pool: null })] }),
          team_two: createTeam({ id: 'team-2', players: [createPlayer({ event_player_id: 's2', full_name: 'Solo Two', pool: null })] }),
        })}
      />
    );
    expect(screen.getByText('Solo One')).toBeInTheDocument();
    expect(screen.getByText('Solo Two')).toBeInTheDocument();
    expect(screen.queryByText(/^B$/)).not.toBeInTheDocument();
  });
});

describe('FrameWizard layout', () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  function mockScreenHeight(height: number) {
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      // Phone-width screen: only the max-width branch of roomyLayoutQuery applies.
      matches: Number(/max-width[^,]*min-height: (\d+)px/.exec(query)?.[1]) <= height,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
  }

  it('puts the remaining count on the Next button until the frame is complete', () => {
    render(<FrameWizard {...defaultProps} localScores={new Map([['p1a-1', 2]])} />);

    expect(screen.getByRole('button', { name: /next frame · 3 left/i })).toBeDisabled();
  });

  it('uses the large layout for doubles on a tall phone', () => {
    mockScreenHeight(700);
    render(<FrameWizard {...defaultProps} />);

    expect(screen.getAllByText('+1 BONUS')).toHaveLength(4);
    expect(screen.getByRole('region', { name: 'Team 1' })).toHaveClass('[container-type:size]');
  });

  it('keeps doubles compact on a short phone', () => {
    mockScreenHeight(553);
    render(<FrameWizard {...defaultProps} />);

    expect(screen.getByRole('region', { name: 'Team 1' })).not.toHaveClass('[container-type:size]');
  });

  it('uses the large layout for singles on a short phone', () => {
    mockScreenHeight(553);
    const match = createMatch({
      team_one: createTeam({ players: [createPlayer({ event_player_id: 'p1', full_name: 'Solo One' })] }),
      team_two: createTeam({ id: 'team-2', players: [createPlayer({ event_player_id: 'p2', full_name: 'Solo Two' })] }),
    });
    render(<FrameWizard {...defaultProps} match={match} />);

    expect(screen.getAllByText('+1 BONUS')).toHaveLength(2);
  });
});
