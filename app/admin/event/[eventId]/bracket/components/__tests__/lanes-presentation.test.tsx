import { fireEvent, render, screen } from '@testing-library/react';
import type { LaneBoardState } from '@/lib/hooks/use-lane-board';
import type { LaneBoard } from '@/lib/types/lane-board';
import { LanesPresentation } from '../lanes-presentation';

const board: LaneBoard = {
  title: 'Thursday Night Putting', event: 'main', event_status: 'bracket', partner_event_id: null,
  lanes: [{ id: 'lane-1', label: 'Lane 1', maintenance: false, lent: null, match: null }],
  on_deck: [{ event: 'main', position: 1, teams: [['Drew Lang'], ['Max Boyd']] }],
};

function renderBoard(state: Partial<LaneBoardState> = {}) {
  const lanes: LaneBoardState = {
    view: 'lanes', setView: jest.fn(), available: true, board, failed: false, isRefreshing: false,
    refresh: jest.fn(), onChange: jest.fn(), ...state,
  };
  const onExit = jest.fn();
  const { container } = render(<LanesPresentation lanes={lanes} stageName="Main stage" onExit={onExit} />);
  return { lanes, onExit, container };
}

beforeEach(() => {
  window.matchMedia = jest.fn().mockImplementation(() => ({
    matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn(),
  }));
});

describe('LanesPresentation', () => {
  it('shows the league, its lanes and who is up next, always dark', () => {
    const { container } = renderBoard();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Thursday Night Putting');
    expect(screen.getByRole('heading', { name: 'Lane 1' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Up next' })).toHaveTextContent('Drew Lang');
    expect(container.firstChild).toHaveClass('dark');
  });

  it('refreshes, switches views and exits', () => {
    const { lanes, onExit } = renderBoard();

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(lanes.refresh).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Bracket' }));
    expect(lanes.setView).toHaveBeenCalledWith('bracket');
    fireEvent.click(screen.getByRole('button', { name: 'Exit (Esc)' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onExit).toHaveBeenCalledTimes(2);
  });

  it('offers a retry when the first read failed', () => {
    const { lanes } = renderBoard({ board: null, failed: true });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(lanes.refresh).toHaveBeenCalledTimes(1);
  });
});
