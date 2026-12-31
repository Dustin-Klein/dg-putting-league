import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Toaster } from '@/components/ui/toaster';
import type { SecondChanceAdminSignup, SecondChancePlayer, SecondChanceSignup } from '@/lib/types/event';
import { RAIL_PAGE_MS, REMOVE_IDLE_MS, SecondChanceRail } from '../second-chance-rail';

const base: SecondChanceSignup = { pending: [], signed_up: [], other_signups: 0, knocked_out: 0, entry_fee: null };
const named = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`);
const nextPage = () => act(() => { jest.advanceTimersByTime(RAIL_PAGE_MS); });

beforeEach(() => {
  jest.useFakeTimers();
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('SecondChanceRail', () => {
  it('lists who can sign up, who has, and how', () => {
    render(<SecondChanceRail signup={{
      pending: ['Blake Ortiz', 'Reese Ibarra'], signed_up: ['Avery Lund'], other_signups: 2, knocked_out: 3, entry_fee: 7.5,
    }} />);

    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('Blake Ortiz')).toBeInTheDocument();
    expect(screen.getByText('Already signed up')).toBeInTheDocument();
    expect(screen.getByText('Avery Lund')).toBeInTheDocument();
    expect(screen.getByText('+2 not in the main event')).toBeInTheDocument();
    expect(screen.getByText('$7.50')).toBeInTheDocument();
    expect(screen.getByText('Not just for knockouts. Anyone can join.')).toBeInTheDocument();
    expect(screen.queryByText(/^\d+ of \d+$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/submit scores at/i)).not.toBeInTheDocument();
  });

  it.each([
    [0, "Nobody's out yet"],
    [4, 'No one left to sign up'],
  ])('explains an empty list with %i knocked out', (knocked_out, text) => {
    render(<SecondChanceRail signup={{ ...base, knocked_out }} />);

    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText('Already signed up')).not.toBeInTheDocument();
  });

  it.each([null, 0])('shows no amount for an entry fee of %s', (entry_fee) => {
    render(<SecondChanceRail signup={{ ...base, entry_fee }} />);

    expect(screen.getByText('See the organizer to sign up')).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });

  it('shows every name of a long list within one cycle, and keeps its place when the list changes', () => {
    const signup = { ...base, pending: named('Player', 41), knocked_out: 41 };
    const { rerender } = render(<SecondChanceRail signup={signup} />);
    const seen = new Set<string>();
    const look = () => screen.getAllByText(/^Player/).forEach((el) => seen.add(el.textContent!));

    look();
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
    nextPage();
    look();
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    rerender(<SecondChanceRail signup={{ ...signup }} />);
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    nextPage();
    look();
    expect(seen.size).toBe(41);

    nextPage();
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
  });

  it('scrolls names too long for their column in both lists, and leaves the rest still', () => {
    jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
    jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.textContent!.length * 10;
    });
    render(<SecondChanceRail signup={{
      ...base, pending: ['Christopher Montgomery', 'Al Yu'], signed_up: ['Alexandria Fitzgerald', 'Bo Li'], knocked_out: 4,
    }} />);

    for (const name of ['Christopher Montgomery', 'Alexandria Fitzgerald']) {
      expect(screen.getByText(name).style.animation).toContain('scroll-name');
    }
    for (const name of ['Al Yu', 'Bo Li']) expect(screen.getByText(name).style.animation).toBe('');
  });

  it('shows as many signed-up names as fit the measured height', () => {
    const observers = new Map<Element, ResizeObserverCallback>();
    global.ResizeObserver = class {
      constructor(private callback: ResizeObserverCallback) {}
      observe(element: Element) { observers.set(element, this.callback); }
      unobserve() {}
      disconnect() {}
    };
    render(
      <SecondChanceRail signup={{ ...base, pending: named('Player', 4), signed_up: named('Signed', 20), knocked_out: 24 }} />,
    );
    const area = screen.getByText('Already signed up').parentElement!.parentElement!;
    area.style.fontSize = '10px';
    const measure = (height: number) => act(() => {
      observers.get(area)!([{ contentRect: { height } } as ResizeObserverEntry], {} as ResizeObserver);
    });
    const shown = () => screen.getAllByText(/^Signed \d/).length;

    expect(shown()).toBe(6);
    // 1.75em header, then 10 rows of 1.63em with 0.125em between them.
    measure(192);
    expect(shown()).toBe(20);
    expect(screen.queryByText(/^\d+ of \d+$/)).not.toBeInTheDocument();
    measure(190);
    expect(shown()).toBe(18);
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    measure(20);
    expect(shown()).toBe(6);
  });
});

describe('removing a player', () => {
  const player = (id: string, full_name = `Player ${id}`): SecondChancePlayer => ({ player_id: id, full_name });
  const players = (count: number) => Array.from({ length: count }, (_, i) => player(String(i + 1)));
  const signupOf = (pending_players: SecondChancePlayer[]): SecondChanceAdminSignup => ({
    ...base, second_chance_id: 'child', pending_players, pending: pending_players.map((p) => p.full_name), knocked_out: 30,
  });
  const undo = jest.fn();
  const onRemove = jest.fn();
  const view = (pending: SecondChancePlayer[]) => (
    <>
      <SecondChanceRail signup={signupOf(pending)} onRemove={onRemove} />
      <Toaster />
    </>
  );
  const list = () => screen.getByRole('list', { name: 'Knocked out, not signed up yet' });
  const rows = () => within(list()).getAllByRole('listitem').map((row) => row.textContent);
  const removeButton = (name: string) => screen.getByRole('button', { name: `Remove ${name}` });
  const isShown = () => !within(list()).getAllByRole('button')[0].classList.contains('pointer-events-none');
  const click = (element: HTMLElement) => act(async () => { fireEvent.click(element); });
  const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
  /** jsdom has no PointerEvent, so fireEvent drops these fields. */
  const move = (pointerType: string, x: number) => {
    const event = new MouseEvent('pointermove', { bubbles: true, screenX: x });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    act(() => { list().dispatchEvent(event); });
  };

  beforeEach(() => {
    undo.mockReset().mockResolvedValue(true);
    onRemove.mockReset().mockResolvedValue(undo);
  });
  afterEach(() => wait(20_000));

  it('has no buttons without a handler', () => {
    render(<SecondChanceRail signup={signupOf(players(2))} />);
    fireEvent.click(list());
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('only shows the buttons on the first tap', async () => {
    render(view(players(2)));
    expect(isShown()).toBe(false);
    move('touch', 1);
    expect(isShown()).toBe(false);
    await click(removeButton('Player 1'));
    expect(onRemove).not.toHaveBeenCalled();
    expect(isShown()).toBe(true);
    await click(removeButton('Player 1'));
    expect(onRemove).toHaveBeenCalledWith(player('1'));
  });

  it('shows the buttons on mouse movement and focus, and hides them when idle', async () => {
    render(view(players(2)));
    move('mouse', 1);
    expect(isShown()).toBe(true);
    await wait(REMOVE_IDLE_MS - 1);
    move('mouse', 2);
    await wait(REMOVE_IDLE_MS - 1);
    expect(isShown()).toBe(true);
    move('mouse', 2);
    await wait(1);
    expect(isShown()).toBe(false);
    act(() => removeButton('Player 2').focus());
    expect(isShown()).toBe(true);
  });

  it('holds the page while the buttons show', async () => {
    render(view(players(25)));
    await wait(RAIL_PAGE_MS - 1);
    move('mouse', 1);
    await wait(REMOVE_IDLE_MS - 1);
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    await wait(1);
    await wait(RAIL_PAGE_MS);
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
  });

  it('keeps rows and targets still while a poll changes the list', async () => {
    const [a, b, c] = players(3);
    const { rerender } = render(view([a, b]));
    move('mouse', 1);
    rerender(view([c, b]));
    expect(rows()).toEqual(['Player 1', 'Player 2']);
    rerender(view([c, a, b]));
    await click(within(list()).getAllByRole('button')[1]);
    expect(onRemove).toHaveBeenCalledWith(b);
    rerender(view([c, a]));
    expect(rows()).toEqual(['Player 1', '']);
    await wait(REMOVE_IDLE_MS);
    expect(rows()).toEqual(['Player 3', 'Player 1']);
  });

  it('keeps the wide layout until idle when a removal leaves one column', async () => {
    const all = players(11);
    const { rerender } = render(view(all));
    move('mouse', 1);
    await click(removeButton('Player 1'));
    rerender(view(all.slice(1)));
    expect(screen.getByRole('complementary')).toHaveClass('w-[35em]');
    expect(screen.getByText('10')).toBeInTheDocument();
    await wait(REMOVE_IDLE_MS);
    expect(screen.getByRole('complementary')).toHaveClass('w-[27.5em]');
  });

  it('moves on to the next page once a page is empty', async () => {
    const all = players(21);
    const { rerender } = render(view(all));
    await wait(RAIL_PAGE_MS);
    expect(rows()[0]).toBe('Player 21');
    move('mouse', 1);
    await click(removeButton('Player 21'));
    rerender(view(all.slice(0, 20)));
    expect(rows()[0]).toBe('Player 1');
    expect(isShown()).toBe(false);
  });

  it('removes the right one of two players with the same name', async () => {
    const twins = [player('x', 'Sam Lee'), player('y', 'Sam Lee')];
    render(view(twins));
    move('mouse', 1);
    await click(screen.getAllByRole('button', { name: 'Remove Sam Lee' })[1]);
    expect(onRemove).toHaveBeenCalledWith(twins[1]);
    expect(rows()).toEqual(['Sam Lee', '']);
  });

  it('blocks further removals while one runs, then moves focus to the next name', async () => {
    let finish!: (value: unknown) => void;
    onRemove.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(view(players(3)));
    act(() => removeButton('Player 1').focus());
    await click(removeButton('Player 1'));
    expect(removeButton('Player 2')).toHaveAttribute('aria-disabled', 'true');
    await click(removeButton('Player 2'));
    expect(onRemove).toHaveBeenCalledTimes(1);
    await act(async () => finish(undo));
    expect(removeButton('Player 2')).toHaveAttribute('aria-disabled', 'false');
    expect(removeButton('Player 2')).toHaveFocus();
  });

  it('puts the row back on Undo', async () => {
    render(view(players(2)));
    move('mouse', 1);
    await click(removeButton('Player 1'));
    expect(rows()).toEqual(['', 'Player 2']);
    expect(screen.getByText('Removed Player 1')).toBeInTheDocument();
    await click(screen.getByRole('button', { name: 'Undo' }));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(rows()).toEqual(['Player 1', 'Player 2']);
  });

  it('leaves the gap and says so when Undo does not make the player pending again', async () => {
    undo.mockResolvedValue(false);
    render(view(players(2)));
    move('mouse', 1);
    await click(removeButton('Player 1'));
    await click(screen.getByRole('button', { name: 'Undo' }));
    expect(rows()).toEqual(['', 'Player 2']);
    expect(screen.getByText('Player 1 is no longer marked not interested')).toBeInTheDocument();
  });

  it('hides the buttons when idle even while a request still runs, and keeps them hidden after it', async () => {
    let finish!: (value: unknown) => void;
    onRemove.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(view(players(2)));
    act(() => removeButton('Player 1').focus());
    await click(removeButton('Player 1'));
    expect(removeButton('Player 1')).toHaveClass('aria-disabled:opacity-50');
    await wait(REMOVE_IDLE_MS);
    expect(removeButton('Player 1')).toHaveAttribute('aria-disabled', 'true');
    expect(removeButton('Player 1')).toHaveClass('opacity-0');
    expect(removeButton('Player 1')).not.toHaveClass('aria-disabled:opacity-50');

    await act(async () => finish(undo));
    expect(screen.getByText('Removed Player 1')).toBeInTheDocument();
    expect(isShown()).toBe(false);
    expect(removeButton('Player 2')).not.toHaveFocus();
  });

  it('reports a failed removal and a failed undo', async () => {
    onRemove.mockRejectedValueOnce(new Error('Already signed up'));
    undo.mockRejectedValue(new Error('Too late'));
    render(view(players(2)));
    move('mouse', 1);
    await click(removeButton('Player 1'));
    expect(screen.getByText('Couldn’t remove Player 1')).toBeInTheDocument();
    expect(screen.getByText('Already signed up')).toBeInTheDocument();
    expect(rows()).toEqual(['Player 1', 'Player 2']);
    await click(removeButton('Player 1'));
    await click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('Couldn’t put Player 1 back')).toBeInTheDocument();
    expect(rows()).toEqual(['', 'Player 2']);
  });
});
