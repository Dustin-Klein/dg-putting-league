import type { ComponentProps } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Status, type Match } from 'brackets-model';
import type { BracketWithTeams } from '@/lib/types/bracket';
import { PresentationView } from '../presentation-view';

const match = {
  id: 1, stage_id: 1, group_id: 1, round_id: 1, number: 1, child_count: 0, status: Status.Completed,
  opponent1: { id: 1, score: 48, result: 'win' }, opponent2: { id: 2, score: 45, result: 'loss' },
} as Match;

const data = {
  bracket: {
    stage: { id: 1, name: 'Main stage', type: 'double_elimination' },
    groups: [{ id: 1, stage_id: 1, number: 1 }],
    rounds: [{ id: 1, stage_id: 1, group_id: 1, number: 1 }],
    matches: [match],
    participants: [],
  },
  teams: [],
  participantTeamMap: {},
  lanes: [],
  laneMap: {},
  eventStatus: 'bracket',
} as unknown as BracketWithTeams;

// jsdom has no layout. The container is 1064x1064, or 1000x1000 inside the fit's padding.
let contentSize = 2000;

function renderView(props: Partial<ComponentProps<typeof PresentationView>> = {}) {
  const callbacks = {
    onToggleHideFinished: jest.fn(),
    onMatchClick: jest.fn(),
    onRefresh: jest.fn(),
    onExit: jest.fn(),
  };
  const element = (next: typeof props = {}) => (
    <PresentationView
      data={data}
      manualScale={0.75}
      hideFinished={false}
      isRefreshing={false}
      {...callbacks}
      {...props}
      {...next}
    />
  );
  const { container, rerender, unmount } = render(element());
  return {
    ...callbacks,
    unmount,
    update: (next: typeof props) => rerender(element(next)),
    content: () => [...container.querySelectorAll('div')].find((div) => div.style.transform.startsWith('scale('))!,
  };
}

const nextFrames = () => act(() => { jest.advanceTimersByTime(100); });

beforeEach(() => {
  jest.useFakeTimers();
  contentSize = 2000;
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  for (const side of ['clientWidth', 'clientHeight'] as const) {
    jest.spyOn(HTMLElement.prototype, side, 'get').mockReturnValue(1064);
  }
  for (const side of ['scrollWidth', 'scrollHeight'] as const) {
    jest.spyOn(HTMLElement.prototype, side, 'get').mockImplementation(() => contentSize);
  }
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('PresentationView', () => {
  it('stays hidden at full size until it has measured, then fits the bracket', () => {
    const { content } = renderView();
    expect(content()).toHaveStyle({ transform: 'scale(1)', visibility: 'hidden' });

    nextFrames();

    expect(content()).toHaveStyle({ transform: 'scale(0.5)', visibility: 'visible' });
    expect(screen.getByText('50% (auto)')).toBeInTheDocument();
  });

  it.each([
    ['the bracket data changes', { data: { ...data } }],
    ['finished matches are hidden', { hideFinished: true }],
  ])('refits when %s', (_, next) => {
    const { content, update } = renderView();
    nextFrames();

    contentSize = 4000;
    update(next);
    nextFrames();

    expect(content()).toHaveStyle({ transform: 'scale(0.25)' });
  });

  it('refits when the window is resized', () => {
    const { content } = renderView();
    nextFrames();

    contentSize = 4000;
    fireEvent(window, new Event('resize'));

    expect(content()).toHaveStyle({ transform: 'scale(0.25)' });
  });

  it('switches between the manual scale and auto-fit', () => {
    const { content } = renderView();
    nextFrames();

    fireEvent.click(screen.getByRole('button', { name: 'Manual' }));
    expect(content()).toHaveStyle({ transform: 'scale(0.75)' });

    fireEvent.click(screen.getByRole('button', { name: 'Auto-fit' }));
    expect(content()).toHaveStyle({ transform: 'scale(0.5)' });
  });

  it('exits on Esc only, and stops listening once closed', () => {
    const { onExit, unmount } = renderView();

    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onExit).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onExit).toHaveBeenCalledTimes(1);

    unmount();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('passes toolbar actions to the page', () => {
    const { onExit, onRefresh, onToggleHideFinished } = renderView();

    fireEvent.click(screen.getByRole('button', { name: 'Hide finished' }));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    fireEvent.click(screen.getByRole('button', { name: 'Exit presentation mode' }));
    fireEvent.click(screen.getByRole('button', { name: 'Exit (Esc)' }));

    expect(onToggleHideFinished).toHaveBeenCalledTimes(1);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(2);
  });

  it('reports the clicked match', () => {
    const { onMatchClick } = renderView({ readOnly: true });
    nextFrames();

    fireEvent.click(screen.getByText('48'));

    expect(onMatchClick).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), 1);
  });

  it('shows the score panel only when given an access code', () => {
    const { update } = renderView();
    expect(screen.queryByText('Access Code')).not.toBeInTheDocument();

    update({ accessCode: 'ABC123' });
    expect(screen.getByText('ABC123')).toBeInTheDocument();
  });
});
