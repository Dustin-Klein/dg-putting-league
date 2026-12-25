import type { ComponentProps } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { LaneBoardState } from '@/lib/hooks/use-lane-board';
import type { LaneBoard } from '@/lib/types/lane-board';
import { LanesPresentation } from '../lanes-presentation';

type Codes = ComponentProps<typeof LanesPresentation>['accessCodes'];

const board: LaneBoard = {
  title: 'Thursday Night Putting', event: 'main', event_status: 'bracket', partner_event_id: null,
  lanes: [{ id: 'lane-1', label: 'Lane 1', maintenance: false, lent: null, match: null }],
  on_deck: [{ event: 'main', position: 1, teams: [['Drew Lang'], ['Max Boyd']] }],
};

function renderBoard(state: Partial<LaneBoardState> = {}, accessCodes?: Codes) {
  const lanes: LaneBoardState = {
    view: 'lanes', setView: jest.fn(), available: true, board, failed: false, isRefreshing: false,
    refresh: jest.fn(), onChange: jest.fn(), ...state,
  };
  const onExit = jest.fn();
  const { container } = render(<LanesPresentation lanes={lanes} stageName="Main stage" onExit={onExit} accessCodes={accessCodes} />);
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

  const both: Partial<LaneBoard> = { partner_event_id: 'event-2' };
  const main = 'Score your match at /scorervr8ab';
  const secondChance = 'Second chancesc42xy';
  it.each<[string, Partial<LaneBoard>, Codes, string]>([
    ['the main event alone', {}, { own: 'rvr8ab', partner: null }, main],
    ['both, from the main event', both, { own: 'rvr8ab', partner: 'sc42xy' }, main + secondChance],
    ['both, from the second chance', { ...both, event: 'second_chance' }, { own: 'sc42xy', partner: 'rvr8ab' }, main + secondChance],
    ['the second chance, from a completed main event', { ...both, event_status: 'completed' },
      { own: 'rvr8ab', partner: 'sc42xy' }, `Score your match at /score${secondChance}`],
    ['the second chance once the main event left play', { event: 'second_chance' },
      { own: 'sc42xy', partner: 'rvr8ab' }, `Score your match at /score${secondChance}`],
    ['the main event, from a completed second chance', { ...both, event: 'second_chance', event_status: 'completed' },
      { own: 'sc42xy', partner: 'rvr8ab' }, main],
  ])('shows the code of %s', (_, next, codes, text) => {
    renderBoard({ board: { ...board, ...next } }, codes);

    expect(screen.getByRole('banner')).toHaveTextContent(`Thursday Night Putting${text}`, { normalizeWhitespace: false });
  });

  it('shows no code line without codes, or before the board says whose they are', () => {
    renderBoard();
    renderBoard({ board: null }, { own: 'rvr8ab', partner: null });
    renderBoard({ board: { ...board, event_status: 'completed' } }, { own: 'rvr8ab', partner: null });

    expect(screen.queryByText(/score your match/i)).not.toBeInTheDocument();
    expect(screen.queryByText('rvr8ab')).not.toBeInTheDocument();
  });

  it('offers a retry when the first read failed', () => {
    const { lanes } = renderBoard({ board: null, failed: true });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(lanes.refresh).toHaveBeenCalledTimes(1);
  });
});
