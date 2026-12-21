import { render, screen } from '@testing-library/react';
import { PayoutsDisplay } from '../payouts-display';

describe('PayoutsDisplay', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });

  const renderWith = (response: { ok: boolean; status: number; body: unknown }) => {
    global.fetch = jest.fn(async () => ({ ...response, json: async () => response.body })) as unknown as typeof fetch;
    render(<PayoutsDisplay eventId="event-1" eventStatus="completed" isAdmin />);
  };

  it('says there are no payouts when the event has no entry fee', async () => {
    renderWith({ ok: true, status: 200, body: null });
    expect(await screen.findByText('No payout information available')).toBeInTheDocument();
  });

  it('reports a failed load', async () => {
    renderWith({ ok: false, status: 404, body: { error: 'Event not found' } });
    expect(await screen.findByText('Failed to load payouts')).toBeInTheDocument();
  });
});
