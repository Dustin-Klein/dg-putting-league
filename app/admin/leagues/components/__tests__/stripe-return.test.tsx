import { act, cleanup, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import type { BillingState, OwnerPlan } from '@/lib/types/billing';
import LeaguesList from '../leagues-list';

const mockRouter = { refresh: jest.fn<unknown, []>() };
jest.mock('../create-league-dialog', () => ({ CreateLeagueDialog: () => null }));
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const plan = (billing: BillingState | null): OwnerPlan => ({
  comp: null, paid: null, used: 1, utcToday: '2027-06-01', enforced: true, ownsLeague: true, billing,
  canSubscribe: billing === 'checkout' || billing === null, price: null,
});

const scrollIntoView = jest.fn();

function load(address: string, billing: BillingState | null) {
  cleanup();
  window.history.replaceState(null, '', address);
  const { rerender, unmount } = render(<LeaguesList leagues={[]} plan={plan(billing)} />);
  return { unmount, save: (next: BillingState) => rerender(<LeaguesList leagues={[]} plan={plan(next)} />) };
}

/** In steps, so React renders between timers as it would in a browser. */
function pass(seconds: number) {
  for (let i = 0; i < seconds; i++) act(() => { jest.advanceTimersByTime(1000); });
}
const text = () => screen.getByRole('region', { name: 'Your plan' }).textContent;
const buttons = () => screen.queryAllByRole('button').map(button => button.textContent);
const url = () => window.location.pathname + window.location.search + window.location.hash;

beforeEach(() => {
  jest.clearAllMocks();
  Element.prototype.scrollIntoView = scrollIntoView;
  jest.useFakeTimers({ now: new Date(2027, 5, 1, 12) });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it.each(['checkout', 'portal'])('reads the %s marker once and keeps the rest of the address', name => {
  load(`/admin/leagues?a=1&${name}=done&b=2#plan`, 'renewing');
  expect(url()).toBe('/admin/leagues?a=1&b=2');
  expect(scrollIntoView).toHaveBeenCalledTimes(1);
});

it('just shows a payment saved before the return', () => {
  load('/admin/leagues?checkout=done#plan', 'renewing');
  expect(text()).toContain('Your subscription renews automatically');
  pass(120);
  expect(text()).not.toContain('Confirming payment');
  expect(mockRouter.refresh).not.toHaveBeenCalled();
});

it.each(['checkout', 'processing'] as const)('confirms a payment while %s, and stops once it is saved', billing => {
  const { save } = load('/admin/leagues?checkout=done#plan', billing);
  expect(text()).toContain('Confirming payment');
  expect(buttons()).toEqual(['Manage billing']);
  pass(9);
  expect(mockRouter.refresh).toHaveBeenCalledTimes(3);
  save('renewing');
  expect(text()).toContain('Your subscription renews automatically');
  pass(120);
  expect(mockRouter.refresh).toHaveBeenCalledTimes(3);
});

it('stops after a minute, and still shows a payment saved later', () => {
  const { save } = load('/admin/leagues?checkout=done#plan', 'checkout');
  pass(59);
  expect(text()).toContain('Confirming payment');
  pass(1);
  expect(text()).toContain('This can take longer than a minute. Manage billing checks again.');
  expect(text()).not.toContain('Confirming payment');
  expect(buttons()).toEqual(['Manage billing']);
  const { length } = mockRouter.refresh.mock.calls;
  pass(120);
  expect(mockRouter.refresh).toHaveBeenCalledTimes(length);
  save('renewing');
  expect(text()).toContain('Your subscription renews automatically');
});

let finishRefresh = () => {};
it.each([
  ['the tab is offline', () => jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false), 0],
  ['a refresh never finishes', () => mockRouter.refresh.mockReturnValueOnce(new Promise<void>(resolve => { finishRefresh = resolve; })), 1],
])('stops confirming after a minute when %s', async (_, block, refreshes) => {
  block();
  load('/admin/leagues?checkout=done#plan', 'checkout');
  pass(60);
  expect(text()).toContain('This can take longer than a minute');
  expect(mockRouter.refresh).toHaveBeenCalledTimes(refreshes);
  // React ties unfinished transitions together, even across tests.
  await act(async () => finishRefresh());
});

it('keeps checking in a hidden tab, so a payment saved there shows on return', () => {
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const { save } = load('/admin/leagues?checkout=done#plan', 'checkout');
  mockRouter.refresh.mockImplementation(() => save('renewing'));
  pass(3);
  mockRouter.refresh.mockReset();
  pass(120);
  hidden.mockReturnValue(false);
  expect(text()).toContain('Your subscription renews automatically');
  expect(mockRouter.refresh).not.toHaveBeenCalled();
});

it('stops refreshing with the card', () => {
  const { unmount } = load('/admin/leagues?checkout=done#plan', 'checkout');
  unmount();
  pass(30);
  expect(mockRouter.refresh).not.toHaveBeenCalled();
});

it('confirms from the first render, on the server too', () => {
  const error = jest.spyOn(console, 'error');
  window.history.replaceState(null, '', '/admin/leagues?checkout=done#plan');
  const page = <LeaguesList leagues={[]} plan={plan('checkout')} />;
  const container = document.body.appendChild(document.createElement('div'));
  container.innerHTML = renderToString(page);
  expect(text()).toContain('Confirming payment');
  expect(buttons()).toEqual(['Manage billing']);
  render(page, { container, hydrate: true });
  expect(text()).toContain('Confirming payment');
  expect(error).not.toHaveBeenCalled();
});

it('refreshes quietly for a few seconds after the portal', () => {
  const { save } = load('/admin/leagues?portal=done#plan', 'renewing');
  pass(6);
  save('ending');
  expect(text()).toContain('Your subscription won’t renew.');
  expect(text()).not.toContain('Confirming payment');
  pass(120);
  expect(mockRouter.refresh).toHaveBeenCalledTimes(3);
});

it.each([
  ['cancelling Checkout', '/admin/leagues#plan', 1],
  ['a normal visit', '/admin/leagues', 0],
])('changes nothing after %s', (_, address, scrolls) => {
  load(address, 'checkout');
  pass(120);
  expect(text()).toContain('Waiting for payment.');
  expect(buttons()).toEqual(['Continue to payment', 'Manage billing']);
  expect(mockRouter.refresh).not.toHaveBeenCalled();
  expect(scrollIntoView).toHaveBeenCalledTimes(scrolls);
});

// A reload, and Back to a page the browser didn't keep, both load the cleaned address again.
it('changes nothing after a reload or Back', () => {
  load('/admin/leagues?checkout=done#plan', 'checkout');
  load(url(), 'checkout');
  pass(120);
  expect(text()).toContain('Waiting for payment.');
  expect(buttons()).toEqual(['Continue to payment', 'Manage billing']);
  expect(mockRouter.refresh).not.toHaveBeenCalled();
  expect(scrollIntoView).toHaveBeenCalledTimes(1);
});
