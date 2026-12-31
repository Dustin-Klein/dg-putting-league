import { act, render, screen } from '@testing-library/react';
import type { SecondChanceSignup } from '@/lib/types/event';
import { RAIL_PAGE_MS, SecondChanceRail } from '../second-chance-rail';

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
