import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { BracketCanvas, type BracketCanvasHandle } from '../bracket-canvas';

beforeEach(() => {
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = jest.fn().mockReturnValue({
    matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn(),
  });
});

/** Whether the click got through to the link and kept its default action. */
function clicks(type: 'click' | 'auxclick', init: MouseEventInit) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
  fireEvent(screen.getByRole('link', { name: 'Sam' }), event);
  return !event.defaultPrevented;
}

// jsdom has no PointerEvent, so coordinates are set through a MouseEvent.
const pointer = (type: string, clientX: number, pointerId = 1) => {
  const event = new MouseEvent(type, { bubbles: true, clientX, clientY: 0 });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  fireEvent(type === 'pointerup' ? window : screen.getByRole('link', { name: 'Sam' }), event);
};

const canvas = () => render(<BracketCanvas><a href="#sam">Sam</a></BracketCanvas>);

it('follows a tap on a link but not a drag or a pinch', () => {
  canvas();
  pointer('pointerdown', 0);
  pointer('pointermove', 3);
  pointer('pointerup', 3);
  expect(clicks('click', { detail: 1 })).toBe(true);

  for (const type of ['click', 'auxclick'] as const) {
    pointer('pointerdown', 0);
    pointer('pointermove', 30);
    pointer('pointerup', 30);
    expect(clicks(type, { detail: 1 })).toBe(false);
  }

  pointer('pointerdown', 0, 1);
  pointer('pointerdown', 50, 2);
  pointer('pointerup', 0, 1);
  pointer('pointerup', 50, 2);
  // Enter works right after a pinch, which ends without a click.
  expect(clicks('click', { detail: 0 })).toBe(true);
  expect(clicks('click', { detail: 1 })).toBe(false);
});

it('keeps the minimap copy inert', () => {
  const { container } = canvas();
  const links = [...container.querySelectorAll('a')];
  expect(links).toHaveLength(2);
  expect(links.map((link) => !!link.closest('[inert]'))).toEqual([false, true]);
});

it('marks the bracket zoomed out below 60%', () => {
  jest.useFakeTimers();
  const ref = createRef<BracketCanvasHandle>();
  const { container } = render(<BracketCanvas ref={ref}><p>Bracket</p></BracketCanvas>);
  const zoomedOut = () => container.querySelector('[data-zoomed-out]') !== null;
  expect(zoomedOut()).toBe(false);
  act(() => { ref.current!.setScale(50); jest.advanceTimersByTime(1000); });
  expect(zoomedOut()).toBe(true);
  act(() => { ref.current!.setScale(60); jest.advanceTimersByTime(1000); });
  expect(zoomedOut()).toBe(false);
  jest.useRealTimers();
});

it('pans to a focused link that is off to the left', () => {
  const { container } = canvas();
  const link = screen.getByRole('link', { name: 'Sam' });
  link.getBoundingClientRect = () => ({ left: -40, right: -10, top: 0, bottom: 20 }) as DOMRect;
  const wrapper = container.querySelector('.react-transform-wrapper')!;
  wrapper.getBoundingClientRect = () => ({ left: 0, right: 300, top: 0, bottom: 200 }) as DOMRect;
  const transform = () => container.querySelector<HTMLElement>('.react-transform-component')!.style.transform;
  const before = transform();
  act(() => link.focus());
  expect(before).not.toContain('40px');
  expect(transform()).toContain('translate(40px, 0px)');
});
