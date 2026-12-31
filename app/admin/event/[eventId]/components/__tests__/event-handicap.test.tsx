import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EntryZoneCell, EvaluationSummaryCard, EventHandicapProvider, ZoneLadderChip } from '../event-handicap';
import type { EvaluationSummary } from '@/lib/types/handicap';
import type { EventWithDetails } from '@/lib/types/event';
import type { EventPlayer } from '@/lib/types/player';

const mockToast = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));

describe('ZoneLadderChip distances popover', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; });

  const locked = {
    zones: [{ zone: 1, distance_ft: 21, league_distance_ft: 21 }, { zone: 2, distance_ft: 27, league_distance_ft: 27 }],
    editable: true, qualification_distance_ft: 25, qualification_editable: false,
  };

  it('explains that a zone move applies in the bracket while qualification stays at the shared distance', async () => {
    const user = userEvent.setup();
    const event = { id: 'event-1', status: 'pre-bracket', qualification_distance_ft: 25 } as EventWithDetails;
    const entry = { id: 'entry', zone: 1, putt_distance_ft: 21, player: { full_name: 'Sam' } } as EventPlayer;
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => locked })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ applied_tonight: true }) });
    render(
      <EventHandicapProvider event={event} onEntriesChanged={jest.fn()}>
        <EntryZoneCell entry={entry} />
      </EventHandicapProvider>
    );
    await user.click(screen.getByRole('button', { name: /Handicap for Sam/ }));
    expect(await screen.findByText(/tonight’s bracket.*still qualify from 25 ft/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Zone 2/ }));
    expect(screen.getByText(/tonight’s bracket.*still qualify from 25 ft/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Why Sam moves to Zone 2'), 'Organizer adjustment');
    await user.click(screen.getByRole('button', { name: 'Move to Zone 2' }));
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({
      description: expect.stringMatching(/Zone 2.*tonight’s bracket.*still qualify from 25 ft/),
    }));
  });

  it('shows the live view qualification distance in the custom-distance note when it differs from event', async () => {
    const user = userEvent.setup();
    const event = { id: 'event-1', status: 'pre-bracket', qualification_distance_ft: 25 } as EventWithDetails;
    const entry = { id: 'entry', zone: 1, putt_distance_ft: 21, player: { full_name: 'Sam' } } as EventPlayer;
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...locked, qualification_distance_ft: 23.5 }),
    });
    render(
      <EventHandicapProvider event={event} onEntriesChanged={jest.fn()}>
        <EntryZoneCell entry={entry} />
      </EventHandicapProvider>
    );
    await user.click(screen.getByRole('button', { name: /Handicap for Sam/ }));
    expect(await screen.findByText(/Everyone putts from 23\.5 ft in qualification\./)).toBeInTheDocument();
    expect(screen.queryByText(/25 ft/)).not.toBeInTheDocument();
  });

  async function openDistances() {
    const user = userEvent.setup();
    const refresh = jest.fn();
    render(
      <EventHandicapProvider event={{ id: 'event-1', status: 'pre-bracket' } as EventWithDetails} onEntriesChanged={refresh}>
        <ZoneLadderChip />
      </EventHandicapProvider>
    );
    await user.click(await screen.findByRole('button', { name: /tonight's zone distances/i }));
    return { user, refresh };
  }

  it('shows stored distances and warnings when a refused save reloads a fixed ladder', async () => {
    let fixed = false;
    global.fetch = jest.fn(async (_url, options) => {
      if (options?.method === 'PUT') {
        fixed = true;
        return { ok: false, status: 409, json: async () => ({ error: 'Bracket started' }) };
      }
      return { ok: true, json: async () => fixed ? { ...locked, editable: false, locked_reason: 'bracket_started' } : locked };
    }) as unknown as typeof fetch;
    const { user } = await openDistances();
    const zone = screen.getByLabelText('Zone 1 distance tonight');
    await user.clear(zone);
    await user.type(zone, '17');
    expect(screen.getByText(/from the league default/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save distances' }));
    await screen.findByText('Fixed: bracket play has started.');
    expect(zone).toBeDisabled();
    expect(zone).toHaveValue(21);
    expect(screen.queryByText(/from the league default/)).not.toBeInTheDocument();
  });

  it('refreshes zones and unlocks qualifying when opened from a locked qualifying view', async () => {
    const updated = {
      ...locked, qualification_editable: true,
      zones: [{ ...locked.zones[0], distance_ft: 22 }, locked.zones[1]],
    };
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => locked })
      .mockResolvedValue({ ok: true, json: async () => updated });
    await openDistances();
    expect(screen.getByLabelText('Qualifying distance')).toBeEnabled();
    expect(screen.getByLabelText('Zone 1 distance tonight')).toHaveValue(22);
  });

  it('ignores a popover refresh that finishes after the distances are saved', async () => {
    let finishRefresh!: () => void;
    const pending = new Promise<void>(resolve => { finishRefresh = resolve; });
    const saved = { ...locked, zones: [{ ...locked.zones[0], distance_ft: 20 }, locked.zones[1]] };
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => locked })
      .mockResolvedValueOnce({ ok: true, json: async () => { await pending; return locked; } })
      .mockResolvedValueOnce({ ok: true, json: async () => saved });

    const { user } = await openDistances();
    const zone = screen.getByLabelText('Zone 1 distance tonight');
    await user.clear(zone);
    await user.type(zone, '20');
    await user.click(screen.getByRole('button', { name: 'Save distances' }));
    const chip = screen.getByRole('button', { name: /Tonight's zone distances: Zone 1 20 feet/ });
    await act(async () => { finishRefresh(); });
    expect(chip).toHaveAccessibleName(/Zone 1 20 feet/);
  });

  it.each([true, false])('saves distances with qualification editable: %s', async editable => {
    const zones = [{ zone: 1, distance_ft: 21 }, { zone: 2, distance_ft: 27 }];
    const view = {
      zones: zones.map(zone => ({ ...zone, league_distance_ft: zone.distance_ft })),
      editable: true, qualification_distance_ft: 25, qualification_editable: editable,
    };
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => view })) as unknown as typeof fetch;
    const { user, refresh } = await openDistances();
    const input = screen.getByLabelText('Qualifying distance');
    const save = screen.getByRole('button', { name: 'Save distances' });
    if (editable) {
      await user.clear(input);
      await user.type(input, '24.555');
      expect(save).toBeDisabled();
      await user.keyboard('{Backspace}');
    } else {
      expect(input).toBeDisabled();
      const zone = screen.getByLabelText('Zone 1 distance tonight');
      await user.clear(zone);
      await user.type(zone, '20');
      zones[0].distance_ft = 20;
    }
    await user.click(save);
    expect(global.fetch).toHaveBeenCalledWith('/api/event/event-1/handicap', expect.objectContaining({
      method: 'PUT', body: JSON.stringify(editable ? { zones, qualification_distance_ft: 24.55 } : { zones }),
    }));
    expect(refresh).toHaveBeenCalled();
  });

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

it('links each player in every result list to their page', () => {
  const entry = (player_number: number, player_name: string, skip_reason: string | null = null) =>
    ({ player_id: player_name, player_name, player_number, zone: 2, new_zone: null, make_pct: 40, putts_attempted: 60, skip_reason });
  render(
    <EvaluationSummaryCard
      leagueId="league-1"
      summary={{
        moved_up: [entry(1, 'Up')],
        moved_down: [entry(2, 'Closer')],
        flagged: [entry(3, 'Flagged')],
        skipped: [entry(4, 'Skipped', 'excluded')],
        unchanged: 0,
      } as unknown as EvaluationSummary}
    />
  );

  for (const [name, number] of [['Up', 1], ['Closer', 2], ['Flagged', 3], ['Skipped', 4]]) {
    expect(screen.getByRole('link', { name: String(name) })).toHaveAttribute('href', `/player/${number}`);
  }
  expect(screen.getByText('Skipped').closest('li')).toHaveTextContent("Skipped — marked don't count");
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
