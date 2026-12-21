import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EvaluationSummaryCard, EventHandicapProvider, ZoneLadderChip } from '../event-handicap';
import type { EvaluationSummary } from '@/lib/types/handicap';
import type { EventWithDetails } from '@/lib/types/event';

describe('ZoneLadderChip distances popover', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });

  it.each([
    ['bracket_started', 'Fixed: bracket play has started.'],
    ['frames', 'Fixed: frames have been recorded for this event.'],
    [null, /Fixed once the first frame is recorded or bracket play starts/],
  ])('explains the lock: %s', async (lockedReason, copy) => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        event_id: 'event-1',
        handicap_enabled: true,
        zones: [{ zone: 1, distance_ft: 21, league_distance_ft: 21 }],
        editable: lockedReason === null,
        locked_reason: lockedReason,
        summary: null,
      }),
    })) as unknown as typeof fetch;
    const user = userEvent.setup();
    render(
      <EventHandicapProvider event={{ id: 'event-1', status: 'bracket' } as EventWithDetails} onEntriesChanged={jest.fn()}>
        <ZoneLadderChip />
      </EventHandicapProvider>
    );

    await user.click(await screen.findByRole('button', { name: /tonight's zone distances/i }));

    expect(await screen.findByText(copy)).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: 'Save distances' })).toHaveLength(lockedReason === null ? 1 : 0);
  });
});

it('links flagged players to the Handicaps tab', () => {
  const flagged = { event_player_id: 'ep', full_name: 'Sam', zone: 2, new_zone: null, make_pct: 40, putts_attempted: 60, skip_reason: null };
  render(
    <EvaluationSummaryCard
      leagueId="league-1"
      summary={{ moved_up: [], moved_down: [], flagged: [flagged], skipped: [], unchanged: 0 } as unknown as EvaluationSummary}
    />
  );

  expect(screen.getByRole('link', { name: /handicaps tab/i })).toHaveAttribute('href', '/admin/leagues/league-1?tab=handicaps');
});
