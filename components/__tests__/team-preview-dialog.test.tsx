import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TeamPreviewDialog } from '@/components/team-preview-dialog';
import { createMockEventPlayers, createMockEventWithDetails } from '@/lib/services/__tests__/test-utils';
import type { EventWithDetails } from '@/lib/types/event';

jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));

function eventWithPaid(paid: number): EventWithDetails {
  const players = createMockEventPlayers(4, 'event-1').map((player, index) => ({
    ...player,
    payment_type: index < paid ? ('cash' as const) : null,
  }));
  return createMockEventWithDetails(
    { id: 'event-1', status: 'pre-bracket', entry_fee_per_player: 10, team_size: 2, viewer_is_admin: true } as never,
    players
  );
}

const loaded = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const failed = { ok: false, status: 500, json: async () => ({ error: 'Internal' }) };

describe('TeamPreviewDialog roster check', () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => { global.fetch = originalFetch; });

  const open = () => render(
    <TeamPreviewDialog event={eventWithPaid(2)} open onOpenChange={jest.fn()} onConfirm={jest.fn()} />
  );
  const previewButton = () => screen.getByRole('button', { name: 'Preview teams' });
  const refocus = () => act(async () => { window.dispatchEvent(new Event('focus')); });

  it('loads the current payments on open and blocks the preview until they arrive', async () => {
    let respond: (value: unknown) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { respond = resolve; }));
    open();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByRole('status')).toHaveTextContent('Updating counts…');
    expect(previewButton()).toBeDisabled();

    await act(async () => { respond(loaded(eventWithPaid(4))); });

    expect(screen.getByText('4 players · 2 teams · everyone marked paid')).toBeInTheDocument();
    expect(previewButton()).toBeEnabled();
  });

  it('does not count an unpaid substituted-out entry against the draw, but names it', async () => {
    const event = eventWithPaid(3);
    const out = event.players[3];
    const [extra] = createMockEventPlayers(1, 'event-1');
    fetchMock.mockResolvedValueOnce(loaded({
      ...event,
      players: [...event.players, { ...extra, id: 'entry-5', payment_type: 'electronic' }],
      substituted_out_ids: [out.id],
    }));
    open();

    const title = await screen.findByText('4 players · 2 teams · everyone marked paid');
    const row = title.closest('li')!;
    expect(row.querySelector('[aria-label="OK"]')).toBeInTheDocument();
    expect(row).toHaveTextContent('3 cash ($30) · 1 electronic');
    expect(row).toHaveTextContent(`1 substituted out (payments included): ${out.player.full_name} (not marked paid).`);
  });

  it('updates on window focus and keeps the last-call checkbox', async () => {
    fetchMock.mockResolvedValueOnce(loaded(eventWithPaid(2))).mockResolvedValueOnce(loaded(eventWithPaid(4)));
    open();
    await screen.findByText('Counts are up to date.');
    expect(screen.getByText(/2 not marked paid/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox'));

    await refocus();

    expect(await screen.findByText(/everyone marked paid/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).toBeChecked();
  });

  it('says the counts may be old after a failed load, until a retry works', async () => {
    fetchMock.mockResolvedValueOnce(failed).mockResolvedValueOnce(loaded(eventWithPaid(4)));
    open();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(await screen.findByRole('alert')).toHaveTextContent('may be out of date');
    expect(previewButton()).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(/everyone marked paid/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(previewButton()).toBeEnabled();
  });

  it('ignores a slow response that a newer one has overtaken', async () => {
    let respondFirst: (value: unknown) => void = () => {};
    fetchMock
      .mockReturnValueOnce(new Promise((resolve) => { respondFirst = resolve; }))
      .mockResolvedValueOnce(loaded(eventWithPaid(4)));
    open();
    await refocus();
    await screen.findByText(/everyone marked paid/);

    await act(async () => { respondFirst(loaded(eventWithPaid(2))); });

    expect(screen.getByText(/everyone marked paid/)).toBeInTheDocument();
  });

  it('keeps a refused preview on screen, and draws again after the roster is rechecked', async () => {
    const message = "1 registered player isn't marked paid";
    fetchMock
      .mockResolvedValueOnce(loaded(eventWithPaid(3)))
      .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: message }) })
      .mockResolvedValueOnce(loaded(eventWithPaid(4)))
      .mockResolvedValueOnce(loaded({ teamSize: 2, teamAssignment: 'random_pairing', players: [], teamPairings: [] }));
    open();
    await screen.findByText('Counts are up to date.');
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(previewButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: 'Start bracket play' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Back to roster check' }));
    expect(await screen.findByText(/everyone marked paid/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(previewButton());

    await waitFor(() => expect(screen.getByRole('button', { name: 'Start bracket play' })).toBeEnabled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  const draw = (name: string) => loaded({
    teamSize: 2,
    teamAssignment: 'random_pairing',
    players: [1, 2].map((n) => ({
      eventPlayerId: `ep-${n}`, playerName: `${name} ${n}`, pfaScore: 1, scoringMethod: 'pfa', pool: n === 1 ? 'A' : 'B', zone: null, puttDistanceFt: null,
    })),
    teamPairings: [{
      seed: 1, poolCombo: name, combinedScore: 2, members: [{ eventPlayerId: 'ep-1', slot: 1 }, { eventPlayerId: 'ep-2', slot: 2 }],
    }],
  });
  const refusal = { ok: false, status: 400, json: async () => ({ error: 'The draw was refused' }) };
  const startButton = () => screen.getByRole('button', { name: 'Start bracket play' });
  const passRosterCheck = async () => {
    await screen.findByText('Counts are up to date.');
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(previewButton());
  };

  /** Previews come from `previews` in order; every roster request finds everyone paid. */
  const queuePreviews = (...previews: unknown[]) => {
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/team-preview') ? previews.shift() : loaded(eventWithPaid(4)));
  };

  function Reopenable() {
    const [isOpen, setIsOpen] = useState(true);
    return (
      <>
        <button type="button" onClick={() => setIsOpen(true)}>Reopen</button>
        <button type="button" onClick={() => setIsOpen(false)}>Close from parent</button>
        <TeamPreviewDialog event={eventWithPaid(4)} open={isOpen} onOpenChange={setIsOpen} onConfirm={jest.fn()} />
      </>
    );
  }
  const outside = (name: string) => screen.getByRole('button', { name, hidden: true });

  it.each([
    ['success', draw('Old')],
    ['refusal', refusal],
  ])('ignores the %s of a preview requested before the dialog was closed', async (_name, late) => {
    let respondOld: (value: unknown) => void = () => {};
    let respondNew: (value: unknown) => void = () => {};
    queuePreviews(
      new Promise((resolve) => { respondOld = resolve; }),
      new Promise((resolve) => { respondNew = resolve; })
    );
    render(<Reopenable />);
    await passRosterCheck();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(outside('Reopen'));
    await passRosterCheck();

    await act(async () => { respondOld(late); });
    expect(screen.queryByText('Old 1')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(startButton()).toBeDisabled();

    await act(async () => { respondNew(draw('New')); });
    expect(screen.getByText('New 1')).toBeInTheDocument();
    expect(startButton()).toBeEnabled();
  });

  it('starts over at the roster check after the parent closes it', async () => {
    queuePreviews(draw('Old'));
    render(<Reopenable />);
    await passRosterCheck();
    await screen.findByText('Old 1');

    fireEvent.click(outside('Close from parent'));
    fireEvent.click(outside('Reopen'));

    expect(await screen.findByText('Counts are up to date.')).toBeInTheDocument();
    expect(screen.queryByText('Old 1')).not.toBeInTheDocument();
  });

  it('drops the previous draw when a reshuffle fails, also after another roster check', async () => {
    queuePreviews(draw('Old'), refusal, refusal);
    render(<Reopenable />);
    await passRosterCheck();
    await screen.findByText('Old 1');

    const expectOnlyRefusal = async () => {
      expect(await screen.findByRole('alert')).toHaveTextContent('The draw was refused');
      expect(screen.queryByText('Old 1')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Build teams by hand' })).not.toBeInTheDocument();
      expect(startButton()).toBeDisabled();
    };
    fireEvent.click(screen.getByRole('button', { name: 'Reshuffle' }));
    await expectOnlyRefusal();

    fireEvent.click(screen.getByRole('button', { name: 'Back to roster check' }));
    await passRosterCheck();
    await expectOnlyRefusal();
  });

  it.each([
    ['the public view of the event', loaded({ ...eventWithPaid(0), viewer_is_admin: false })],
    ['a 401', { ok: false, status: 401, json: async () => ({ error: 'Unauthorized' }) }],
  ])('asks the organizer to sign in again on %s', async (_name, response) => {
    fetchMock.mockResolvedValueOnce(response);
    open();
    fireEvent.click(screen.getByRole('checkbox'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Sign in again');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/auth/login?next=%2Fadmin%2Fevent%2Fevent-1');
    expect(screen.queryByText(/4 not marked paid/)).not.toBeInTheDocument();
    expect(screen.queryByText('Counts are up to date.')).not.toBeInTheDocument();
    expect(previewButton()).toBeDisabled();
  });

  it('draws the teams only after the roster check', async () => {
    fetchMock.mockResolvedValueOnce(loaded(eventWithPaid(4)));
    open();
    await screen.findByText('Counts are up to date.');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(loaded({ teamSize: 2, teamAssignment: 'random_pairing', players: [], teamPairings: [] }));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(previewButton());

    await waitFor(() => expect(screen.getByText('Team preview')).toBeInTheDocument());
    expect(fetchMock).toHaveBeenLastCalledWith('/api/event/event-1/team-preview', expect.objectContaining({ method: 'POST' }));
  });

  it('warns on unconfirmed starting zones with each player zone without blocking preview, and clears once confirmed', async () => {
    const zoneEvent: EventWithDetails = {
      ...eventWithPaid(4),
      handicap_enabled: true,
      qualification_round_enabled: true,
      qualification_distance_ft: 27,
      players: eventWithPaid(4).players.map((player) => ({ ...player, zone: 2, putt_distance_ft: 27 })),
    };
    const zones = [
      { zone: 1, distance_ft: 21 },
      { zone: 2, distance_ft: 27 },
      { zone: 3, distance_ft: 33 },
    ];
    const unconfirmed = {
      event_id: 'event-1',
      qualification_distance_ft: 27,
      zones,
      players: [
        {
          event_player_id: 'ep-1',
          player_id: 'p-1',
          player_name: 'New Player One',
          player_number: 1,
          frames_completed: 5,
          frames_required: 5,
          putts_made: 13,
          putts_attempted: 15,
          current_zone: 2,
          suggested_zone: 3,
          revision: 'r1',
          confirmed: false,
          score_changed: false,
        },
        {
          event_player_id: 'ep-2',
          player_id: 'p-2',
          player_name: 'New Player Two',
          player_number: 2,
          frames_completed: 5,
          frames_required: 5,
          putts_made: 5,
          putts_attempted: 15,
          current_zone: 1,
          suggested_zone: 1,
          revision: 'r2',
          confirmed: false,
          score_changed: false,
        },
      ],
    };
    const allConfirmed = {
      ...unconfirmed,
      players: unconfirmed.players.map((player) => ({ ...player, confirmed: true })),
    };

    let confirmedNow = false;
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/starting-zones')) return loaded(confirmedNow ? allConfirmed : unconfirmed);
      return loaded(zoneEvent);
    });

    render(<TeamPreviewDialog event={zoneEvent} open onOpenChange={jest.fn()} onConfirm={jest.fn()} />);

    const warnTitle = await screen.findByText('2 starting zones not confirmed');
    const warnRow = warnTitle.closest('li')!;
    expect(warnRow.querySelector('[aria-label="Check"]')).toBeInTheDocument();
    expect(warnRow).toHaveTextContent('New Player One (Zone 2, 27 ft), New Player Two (Zone 1, 21 ft).');

    // Warning never blocks starting the bracket.
    fireEvent.click(screen.getByRole('checkbox'));
    expect(previewButton()).toBeEnabled();

    // Once confirmed, refocusing clears the warning to OK.
    confirmedNow = true;
    await refocus();
    const okTitle = await screen.findByText('Starting zones confirmed');
    expect(okTitle.closest('li')!.querySelector('[aria-label="OK"]')).toBeInTheDocument();
    expect(screen.queryByText(/not confirmed/)).not.toBeInTheDocument();
  });

  it('warns without blocking when loading starting zones fails in the roster check', async () => {
    const zoneEvent: EventWithDetails = {
      ...eventWithPaid(4),
      handicap_enabled: true,
      qualification_round_enabled: true,
      qualification_distance_ft: 27,
      players: eventWithPaid(4).players.map((player) => ({ ...player, zone: 2, putt_distance_ft: 27 })),
    };
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/starting-zones')) return failed;
      return loaded(zoneEvent);
    });

    render(<TeamPreviewDialog event={zoneEvent} open onOpenChange={jest.fn()} onConfirm={jest.fn()} />);

    expect(await screen.findByText('Couldn’t check starting zones')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(previewButton()).toBeEnabled();
  });

  it('uses singular wording when one player starting zone is not confirmed', async () => {
    const zoneEvent: EventWithDetails = {
      ...eventWithPaid(4),
      handicap_enabled: true,
      qualification_round_enabled: true,
      qualification_distance_ft: 27,
      players: eventWithPaid(4).players.map((player) => ({ ...player, zone: 2, putt_distance_ft: 27 })),
    };
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/starting-zones')) {
        return loaded({
          event_id: 'event-1',
          qualification_distance_ft: 27,
          zones: [{ zone: 2, distance_ft: 27 }],
          players: [{
            event_player_id: 'ep-1',
            player_id: 'p-1',
            player_name: 'Solo Newcomer',
            player_number: 9,
            frames_completed: 5,
            frames_required: 5,
            putts_made: 11,
            putts_attempted: 15,
            current_zone: 2,
            suggested_zone: 2,
            revision: 'r1',
            confirmed: false,
            score_changed: false,
          }],
        });
      }
      return loaded(zoneEvent);
    });

    render(<TeamPreviewDialog event={zoneEvent} open onOpenChange={jest.fn()} onConfirm={jest.fn()} />);

    const warnTitle = await screen.findByText('1 starting zone not confirmed');
    expect(warnTitle.closest('li')).toHaveTextContent('Solo Newcomer will play from Zone 2 (27 ft).');
    fireEvent.click(screen.getByRole('checkbox'));
    expect(previewButton()).toBeEnabled();
  });

  it('enables Preview teams as soon as the event arrives even if starting-zones never resolves', async () => {
    const zoneEvent: EventWithDetails = {
      ...eventWithPaid(4),
      handicap_enabled: true,
      qualification_round_enabled: true,
      qualification_distance_ft: 27,
      players: eventWithPaid(4).players.map((player) => ({ ...player, zone: 2, putt_distance_ft: 27 })),
    };
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/starting-zones')) return new Promise(() => {});
      return Promise.resolve(loaded(zoneEvent));
    });

    render(<TeamPreviewDialog event={zoneEvent} open onOpenChange={jest.fn()} onConfirm={jest.fn()} />);

    expect(await screen.findByText('Counts are up to date.')).toBeInTheDocument();
    expect(screen.getByText('Checking starting zones…')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(previewButton()).toBeEnabled();
  });

  it('ignores a slow starting-zones response overtaken by a newer focus refresh', async () => {
    const zoneEvent: EventWithDetails = {
      ...eventWithPaid(4),
      handicap_enabled: true,
      qualification_round_enabled: true,
      qualification_distance_ft: 27,
      players: eventWithPaid(4).players.map((player) => ({ ...player, zone: 2, putt_distance_ft: 27 })),
    };
    let resolveSlowZones!: (value: unknown) => void;
    let zonesCalls = 0;
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith('/starting-zones')) {
        zonesCalls += 1;
        if (zonesCalls === 1) return new Promise((resolve) => { resolveSlowZones = resolve; });
        return Promise.resolve(loaded({
          event_id: 'event-1',
          qualification_distance_ft: 27,
          zones: [{ zone: 2, distance_ft: 27 }],
          players: [{
            event_player_id: 'ep-1', player_id: 'p-1', player_name: 'Alice', player_number: 1,
            frames_completed: 5, frames_required: 5, putts_made: 11, putts_attempted: 15,
            current_zone: 2, suggested_zone: 2, revision: 'r1', confirmed: true, score_changed: false,
          }],
        }));
      }
      return Promise.resolve(loaded(zoneEvent));
    });

    render(<TeamPreviewDialog event={zoneEvent} open onOpenChange={jest.fn()} onConfirm={jest.fn()} />);
    expect(await screen.findByText('Checking starting zones…')).toBeInTheDocument();

    await refocus();
    expect(await screen.findByText('Starting zones confirmed')).toBeInTheDocument();

    await act(async () => {
      resolveSlowZones(loaded({
        event_id: 'event-1',
        qualification_distance_ft: 27,
        zones: [{ zone: 2, distance_ft: 27 }],
        players: [{
          event_player_id: 'ep-1', player_id: 'p-1', player_name: 'Alice', player_number: 1,
          frames_completed: 5, frames_required: 5, putts_made: 11, putts_attempted: 15,
          current_zone: 2, suggested_zone: 2, revision: 'r1', confirmed: false, score_changed: false,
        }],
      }));
    });
    expect(screen.getByText('Starting zones confirmed')).toBeInTheDocument();
    expect(screen.queryByText(/not confirmed/)).not.toBeInTheDocument();
  });
});
