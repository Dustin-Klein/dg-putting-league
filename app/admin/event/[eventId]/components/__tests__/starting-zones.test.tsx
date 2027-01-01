import { StrictMode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EventWithDetails } from '@/lib/types/event';
import type { EventStartingZones, StartingZoneSuggestion } from '@/lib/types/handicap';
import { StartingZonesCard } from '../starting-zones';

const mockToast = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));

const realtime: {
  filter?: unknown;
  onChange?: () => void;
  unsubscribe?: jest.Mock;
} = {};

jest.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const unsubscribe = jest.fn();
    realtime.unsubscribe = unsubscribe;
    const channel = {
      on: (_type: string, filter: unknown, callback: () => void) => {
        realtime.filter = filter;
        realtime.onChange = callback;
        return channel;
      },
      subscribe: () => channel,
      unsubscribe,
    };
    return { channel: () => channel };
  },
}));

const ZONES = [
  { zone: 1, distance_ft: 21 },
  { zone: 2, distance_ft: 27 },
  { zone: 3, distance_ft: 33 },
];

function makeEvent(overrides: Partial<EventWithDetails> = {}): EventWithDetails {
  return {
    id: 'event-1',
    league_id: 'league-1',
    status: 'pre-bracket',
    viewer_is_admin: true,
    handicap_enabled: true,
    qualification_round_enabled: true,
    qualification_frame_count: 5,
    qualification_distance_ft: 27,
    players: [],
    substituted_out_ids: [],
    ...overrides,
  } as unknown as EventWithDetails;
}

function makePlayer(overrides: Partial<StartingZoneSuggestion> = {}): StartingZoneSuggestion {
  return {
    event_player_id: 'ep-1',
    player_id: 'p-1',
    player_name: 'Alice Putter',
    player_number: 11,
    frames_completed: 5,
    frames_required: 5,
    putts_made: 11,
    putts_attempted: 15,
    current_zone: 2,
    suggested_zone: 2,
    revision: 'rev-1',
    confirmed: false,
    score_changed: false,
    ...overrides,
  };
}

function makePayload(players: StartingZoneSuggestion[], overrides: Partial<EventStartingZones> = {}): EventStartingZones {
  return {
    event_id: 'event-1',
    qualification_distance_ft: 27,
    zones: ZONES,
    players,
    ...overrides,
  };
}

const json = (status: number, body: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

const originalFetch = global.fetch;
let fetchMock: jest.Mock;

beforeEach(() => {
  mockToast.mockReset();
  realtime.filter = undefined;
  realtime.onChange = undefined;
  realtime.unsubscribe = undefined;
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  global.fetch = originalFetch;
});

const rowFor = (name: string) => screen.getByRole('link', { name }).closest('li')!;

describe('StartingZonesCard', () => {
  it.each([
    ['non-admin', { viewer_is_admin: false }],
    ['created event', { status: 'created' as const }],
    ['bracket event', { status: 'bracket' as const }],
    ['completed event', { status: 'completed' as const }],
    ['non-handicap event', { handicap_enabled: false }],
    ['no qualification round', { qualification_round_enabled: false }],
    ['legacy zone event without shared distance', { qualification_distance_ft: null }],
  ])('renders nothing and makes no request for %s', (_label, overrides) => {
    const { container } = render(
      <StartingZonesCard event={makeEvent(overrides)} onZonesConfirmed={jest.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('loads under React StrictMode after the first mount fetch is aborted', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => new Promise((resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      queueMicrotask(() => {
        if (!signal?.aborted) resolve(json(200, makePayload([makePlayer({ player_name: 'Strict Alice' })])));
      });
    }));

    render(
      <StrictMode>
        <StartingZonesCard event={makeEvent()} onZonesConfirmed={jest.fn()} />
      </StrictMode>
    );

    expect(await screen.findByRole('link', { name: 'Strict Alice' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('renders nothing when GET returns no players', async () => {
    fetchMock.mockResolvedValueOnce(json(200, makePayload([])));
    const { container } = render(
      <StartingZonesCard event={makeEvent()} onZonesConfirmed={jest.fn()} />
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
  });

  it('renders all four states with the expected copy and controls', async () => {
    const players = [
      makePlayer({
        event_player_id: 'ep-qualifying',
        player_name: 'Sam Qualifying',
        player_number: 1,
        frames_completed: 2,
        frames_required: 5,
        putts_made: 4,
        putts_attempted: 6,
        suggested_zone: null,
      }),
      makePlayer({
        event_player_id: 'ep-ready',
        player_name: 'Alex Ready',
        player_number: 2,
        putts_made: 11,
        putts_attempted: 15,
        current_zone: 2,
        suggested_zone: 3,
      }),
      makePlayer({
        event_player_id: 'ep-confirmed',
        player_name: 'Cara Confirmed',
        player_number: 3,
        putts_made: 13,
        putts_attempted: 15,
        current_zone: 3,
        suggested_zone: 3,
        confirmed: true,
      }),
      makePlayer({
        event_player_id: 'ep-changed',
        player_name: 'Dan Changed',
        player_number: 4,
        putts_made: 6,
        putts_attempted: 15,
        current_zone: 2,
        suggested_zone: 1,
        confirmed: true,
        score_changed: true,
      }),
    ];
    fetchMock.mockResolvedValueOnce(json(200, makePayload(players)));
    render(<StartingZonesCard event={makeEvent()} onZonesConfirmed={jest.fn()} />);

    expect(await screen.findByText('Starting zones')).toBeInTheDocument();
    expect(screen.getByText('A suggestion from a few putts. You decide.')).toBeInTheDocument();

    const qualifyingRow = within(rowFor('Sam Qualifying'));
    expect(qualifyingRow.getByText('Still qualifying')).toBeInTheDocument();
    expect(qualifyingRow.getByText(/2 of 5 frames/)).toBeInTheDocument();
    expect(qualifyingRow.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(qualifyingRow.queryByRole('button', { name: /Confirm/ })).not.toBeInTheDocument();

    const readyRow = within(rowFor('Alex Ready'));
    expect(readyRow.getByText(/11 of 15 from 27 ft/)).toBeInTheDocument();
    expect(readyRow.getByRole('radio', { name: /Zone 3, 33 feet, suggested/ })).toBeChecked();
    expect(readyRow.getByRole('button', { name: 'Confirm for Alex Ready' })).toBeEnabled();

    const confirmedRow = within(rowFor('Cara Confirmed'));
    expect(confirmedRow.getByText('Confirmed')).toBeInTheDocument();
    expect(confirmedRow.getByRole('radio', { name: /Zone 3/ })).toBeChecked();
    expect(confirmedRow.getByRole('button', { name: 'Confirm for Cara Confirmed' })).toBeDisabled();

    const changedRow = within(rowFor('Dan Changed'));
    expect(changedRow.getByText('Score changed')).toBeInTheDocument();
    expect(changedRow.getByText(/6 of 15 from 27 ft · New suggestion: Zone 1/)).toBeInTheDocument();
    expect(changedRow.getByRole('radio', { name: /Zone 1, 21 feet, suggested/ })).toBeChecked();
    expect(changedRow.getByRole('button', { name: 'Confirm for Dan Changed' })).toBeEnabled();
  });

  it('lets an organizer pick a different zone, confirm it, and later change a confirmed row', async () => {
    const user = userEvent.setup();
    const onZonesConfirmed = jest.fn();
    const initial = makePlayer({ event_player_id: 'ep-1', player_name: 'Alice', suggested_zone: 3, current_zone: 2, revision: 'r1' });
    const afterFirst = makePlayer({ ...initial, current_zone: 1, confirmed: true });
    const afterSecond = makePlayer({ ...initial, current_zone: 3, confirmed: true });

    fetchMock
      .mockResolvedValueOnce(json(200, makePayload([initial])))
      .mockResolvedValueOnce(json(200, makePayload([afterFirst])))
      .mockResolvedValueOnce(json(200, makePayload([afterFirst])))
      .mockResolvedValueOnce(json(200, makePayload([afterSecond])))
      .mockResolvedValueOnce(json(200, makePayload([afterSecond])));

    render(<StartingZonesCard event={makeEvent()} onZonesConfirmed={onZonesConfirmed} />);
    await screen.findByText('Starting zones');

    const row = within(rowFor('Alice'));
    await user.click(row.getByRole('radio', { name: /Zone 1/ }));
    await user.click(row.getByRole('button', { name: 'Confirm for Alice' }));

    expect(await row.findByText('Confirmed')).toBeInTheDocument();
    expect(row.getByRole('button', { name: 'Confirm for Alice' })).toBeDisabled();
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/event/event-1/starting-zones',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          assignments: [{
            event_player_id: 'ep-1',
            zone: 1,
            revision: 'r1',
            expected_zone: 2,
            expected_confirmed: false,
          }],
        }),
      })
    );
    expect(onZonesConfirmed).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith({ title: 'Starting zone confirmed', description: 'Alice: Zone 1' });

    // Confirmed row can be changed and confirmed again before bracket starts.
    await user.click(row.getByRole('radio', { name: /Zone 3/ }));
    expect(row.getByRole('button', { name: 'Confirm for Alice' })).toBeEnabled();
    await user.click(row.getByRole('button', { name: 'Confirm for Alice' }));

    await waitFor(() => expect(onZonesConfirmed).toHaveBeenCalledTimes(2));
    const postCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(JSON.parse(postCalls[1][1].body as string)).toEqual({
      assignments: [{
        event_player_id: 'ep-1',
        zone: 3,
        revision: 'r1',
        expected_zone: 1,
        expected_confirmed: true,
      }],
    });
  });

  it('keeps an unconfirmed zone pick across background refreshes until that player revision changes', async () => {
    const user = userEvent.setup();
    const alice = makePlayer({ event_player_id: 'ep-a', player_name: 'Alice', player_number: 1, suggested_zone: 2, revision: 'a-1' });
    const bobQualifying = makePlayer({
      event_player_id: 'ep-b',
      player_name: 'Bob',
      player_number: 2,
      frames_completed: 3,
      suggested_zone: null,
      revision: 'b-1',
    });
    const bobReady = makePlayer({
      event_player_id: 'ep-b',
      player_name: 'Bob',
      player_number: 2,
      frames_completed: 5,
      suggested_zone: 3,
      revision: 'b-2',
    });
    const aliceRevised = makePlayer({
      ...alice,
      putts_made: 5,
      suggested_zone: 1,
      revision: 'a-2',
    });

    fetchMock
      .mockResolvedValueOnce(json(200, makePayload([alice, bobQualifying])))
      .mockResolvedValueOnce(json(200, makePayload([alice, bobReady])))
      .mockResolvedValueOnce(json(200, makePayload([aliceRevised, bobReady])));

    render(<StartingZonesCard event={makeEvent()} onZonesConfirmed={jest.fn()} />);
    await screen.findByText('Starting zones');
    expect(realtime.filter).toEqual({
      event: '*',
      schema: 'putting_league',
      table: 'qualification_frames',
      filter: 'event_id=eq.event-1',
    });

    // Organizer picks Zone 3 for Alice but does not confirm yet.
    await user.click(within(rowFor('Alice')).getByRole('radio', { name: /Zone 3/ }));
    expect(within(rowFor('Alice')).getByRole('radio', { name: /Zone 3/ })).toBeChecked();

    // Realtime frame arrives for Bob; Alice's revision is unchanged so her pick survives.
    act(() => realtime.onChange?.());
    await waitFor(() => expect(within(rowFor('Bob')).getByRole('radio', { name: /Zone 3/ })).toBeChecked());
    expect(within(rowFor('Alice')).getByRole('radio', { name: /Zone 3/ })).toBeChecked();

    // Realtime update changes Alice's revision; her draft resets to the new suggestion (Zone 1).
    act(() => realtime.onChange?.());
    await waitFor(() => expect(within(rowFor('Alice')).getByRole('radio', { name: /Zone 1/ })).toBeChecked());
  });

  it('Confirm all sends only ready unconfirmed rows with their currently picked zones in one request', async () => {
    const user = userEvent.setup();
    const onZonesConfirmed = jest.fn();
    const players = [
      makePlayer({ event_player_id: 'ep-qual', player_name: 'Qualifying', player_number: 1, frames_completed: 2, suggested_zone: null, revision: 'r-q' }),
      makePlayer({ event_player_id: 'ep-1', player_name: 'Ready One', player_number: 2, suggested_zone: 2, revision: 'r-1' }),
      makePlayer({ event_player_id: 'ep-2', player_name: 'Ready Two', player_number: 3, suggested_zone: 3, revision: 'r-2' }),
      makePlayer({ event_player_id: 'ep-conf', player_name: 'Already Confirmed', player_number: 4, current_zone: 2, suggested_zone: 2, confirmed: true, revision: 'r-c' }),
      makePlayer({ event_player_id: 'ep-chg', player_name: 'Score Changed', player_number: 5, current_zone: 2, suggested_zone: 3, confirmed: true, score_changed: true, revision: 'r-s' }),
    ];
    const afterAll = players.map((player) =>
      player.event_player_id === 'ep-1'
        ? { ...player, current_zone: 1, confirmed: true }
        : player.event_player_id === 'ep-2'
          ? { ...player, current_zone: 3, confirmed: true }
          : player
    );

    fetchMock
      .mockResolvedValueOnce(json(200, makePayload(players)))
      .mockResolvedValueOnce(json(200, makePayload(afterAll)))
      .mockResolvedValueOnce(json(200, makePayload(afterAll)));

    render(<StartingZonesCard event={makeEvent()} onZonesConfirmed={onZonesConfirmed} />);
    await screen.findByText('Starting zones');

    // Organizer overrides Ready One to Zone 1 before clicking Confirm all.
    await user.click(within(rowFor('Ready One')).getByRole('radio', { name: /Zone 1/ }));
    await user.click(screen.getByRole('button', { name: 'Confirm all' }));

    await waitFor(() => expect(onZonesConfirmed).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/event/event-1/starting-zones',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          assignments: [
            { event_player_id: 'ep-1', zone: 1, revision: 'r-1', expected_zone: 2, expected_confirmed: false },
            { event_player_id: 'ep-2', zone: 3, revision: 'r-2', expected_zone: 2, expected_confirmed: false },
          ],
        }),
      })
    );
    expect(screen.getByRole('button', { name: 'Confirm all' })).toBeDisabled();
    expect(mockToast).toHaveBeenCalledWith({
      title: 'Starting zones confirmed',
      description: '2 starting zones confirmed',
    });
  });

  it('reloads and explains after a 409 conflict using the server reason, keeps unaffected drafts, and clears after the next save', async () => {
    const user = userEvent.setup();
    const onZonesConfirmed = jest.fn();
    const alice = makePlayer({ event_player_id: 'ep-a', player_name: 'Alice', player_number: 1, suggested_zone: 2, revision: 'a-1' });
    const bob = makePlayer({ event_player_id: 'ep-b', player_name: 'Bob', player_number: 2, suggested_zone: 2, revision: 'b-1' });
    const aliceUpdated = makePlayer({ ...alice, putts_made: 14, suggested_zone: 3, revision: 'a-2' });
    const bothConfirmed = [
      { ...aliceUpdated, current_zone: 3, confirmed: true },
      { ...bob, current_zone: 1, confirmed: true },
    ];

    fetchMock
      .mockResolvedValueOnce(json(200, makePayload([alice, bob])))
      .mockResolvedValueOnce(json(409, { error: 'Alice’s qualification score changed. No zones were saved. Check the list again.' }))
      .mockResolvedValueOnce(json(200, makePayload([aliceUpdated, bob])))
      .mockResolvedValueOnce(json(200, makePayload(bothConfirmed)))
      .mockResolvedValueOnce(json(200, makePayload(bothConfirmed)));

    render(<StartingZonesCard event={makeEvent()} onZonesConfirmed={onZonesConfirmed} />);
    await screen.findByText('Starting zones');

    // Organizer picks Zone 1 for both Alice and Bob.
    await user.click(within(rowFor('Alice')).getByRole('radio', { name: /Zone 1/ }));
    await user.click(within(rowFor('Bob')).getByRole('radio', { name: /Zone 1/ }));
    await user.click(screen.getByRole('button', { name: 'Confirm all' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Alice’s qualification score changed. No zones were saved. Check the list again.');
    expect(screen.getByRole('alert')).not.toHaveTextContent('Updated with the latest scores');
    await waitFor(() => expect(within(rowFor('Alice')).getByText(/14 of 15 from 27 ft/)).toBeInTheDocument());
    // Alice's revision changed, so her picker resets to the new suggestion (Zone 3).
    expect(within(rowFor('Alice')).getByRole('radio', { name: /Zone 3/ })).toBeChecked();
    // Bob's revision did not change, so his unconfirmed pick (Zone 1) survives the 409 reload.
    expect(within(rowFor('Bob')).getByRole('radio', { name: /Zone 1/ })).toBeChecked();
    expect(onZonesConfirmed).toHaveBeenCalledTimes(1);

    // Next successful action clears the alert.
    await user.click(screen.getByRole('button', { name: 'Confirm all' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it.each([
    ['is refused', () => Promise.resolve(json(500, { error: 'Temporary outage' }))],
    ['loses its connection', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('shows the server reason once when the reload after a 409 %s', async (_name, failedReload) => {
    const user = userEvent.setup();
    const alice = makePlayer({ event_player_id: 'ep-a', player_name: 'Alice', suggested_zone: 2, revision: 'a-1' });
    fetchMock
      .mockResolvedValueOnce(json(200, makePayload([alice])))
      .mockResolvedValueOnce(json(409, { error: 'Alice’s starting zone was already updated. No zones were saved. Check the list again.' }))
      .mockImplementationOnce(failedReload);

    const { unmount } = render(<StartingZonesCard event={makeEvent()} onZonesConfirmed={jest.fn()} />);
    await screen.findByText('Starting zones');

    await user.click(within(rowFor('Alice')).getByRole('button', { name: 'Confirm for Alice' }));

    await screen.findByText('Couldn’t refresh starting zones. The list below may be out of date.');
    const alerts = screen.getAllByRole('alert');
    expect(alerts.map((el) => el.textContent).join(' ')).toContain(
      'Alice’s starting zone was already updated. No zones were saved. Check the list again.'
    );
    expect(alerts.map((el) => el.textContent).join(' ')).toContain(
      'Couldn’t refresh starting zones. The list below may be out of date.'
    );
    expect(alerts.map((el) => el.textContent).join(' ')).not.toContain('Updated with the latest scores');

    unmount();
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('toasts the 409 reason and hides the card when the reloaded list is empty', async () => {
    const user = userEvent.setup();
    const alice = makePlayer({ event_player_id: 'ep-a', player_name: 'Alice', suggested_zone: 2, revision: 'a-1' });
    const reason = 'Alice is no longer marked as paid. No zones were saved. Check the list again.';
    fetchMock
      .mockResolvedValueOnce(json(200, makePayload([alice])))
      .mockResolvedValueOnce(json(409, { error: reason }))
      .mockResolvedValueOnce(json(200, makePayload([])))
      .mockResolvedValueOnce(json(200, makePayload([alice])));

    const { container } = render(<StartingZonesCard event={makeEvent()} onZonesConfirmed={jest.fn()} />);
    await screen.findByText('Starting zones');

    await user.click(within(rowFor('Alice')).getByRole('button', { name: 'Confirm for Alice' }));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(mockToast).toHaveBeenCalledWith({
      title: 'Could not confirm starting zones',
      description: reason,
      variant: 'destructive',
    });

    // If someone later reappears, the old 409 alert must not come back.
    act(() => realtime.onChange?.());
    expect(await screen.findByRole('link', { name: 'Alice' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('toasts the 409 reason if a bracket-start refresh unmounts the card before the reload finishes', async () => {
    const user = userEvent.setup();
    const alice = makePlayer({ event_player_id: 'ep-a', player_name: 'Alice', suggested_zone: 2, revision: 'a-1' });
    const reason = 'Starting zones can only be confirmed before bracket play starts';
    const onUnmount = { current: () => {} };
    fetchMock
      .mockResolvedValueOnce(json(200, makePayload([alice])))
      .mockResolvedValueOnce(json(409, { error: reason }))
      .mockImplementationOnce(() => new Promise(() => {}));

    const view = render(
      <StartingZonesCard
        event={makeEvent()}
        onZonesConfirmed={() => { onUnmount.current(); }}
      />
    );
    onUnmount.current = view.unmount;
    await screen.findByText('Starting zones');

    await user.click(within(rowFor('Alice')).getByRole('button', { name: 'Confirm for Alice' }));
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith({
      title: 'Could not confirm starting zones',
      description: reason,
      variant: 'destructive',
    }));
  });

  it('picks up a score that arrives while a confirm POST is in flight', async () => {
    const user = userEvent.setup();
    const alice = makePlayer({ event_player_id: 'ep-a', player_name: 'Alice', player_number: 1, suggested_zone: 2, revision: 'a-1' });
    const bobQualifying = makePlayer({
      event_player_id: 'ep-b', player_name: 'Bob', player_number: 2, frames_completed: 4, suggested_zone: null, revision: 'b-1',
    });
    const aliceConfirmed = { ...alice, current_zone: 2, confirmed: true };
    const bobReady = { ...bobQualifying, frames_completed: 5, putts_made: 13, putts_attempted: 15, suggested_zone: 3, revision: 'b-2' };

    let resolvePost!: (value: unknown) => void;
    let getCount = 0;
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return new Promise((resolve) => { resolvePost = resolve; });
      }
      getCount += 1;
      if (getCount === 1) return Promise.resolve(json(200, makePayload([alice, bobQualifying])));
      // Second GET is the Realtime read started during the POST (aborted by invalidate); third is the post-save follow-up.
      if (getCount === 2) {
        return new Promise((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
          setTimeout(() => resolve(json(200, makePayload([alice, bobReady]))), 1000);
        });
      }
      return Promise.resolve(json(200, makePayload([aliceConfirmed, bobReady])));
    });

    render(<StartingZonesCard event={makeEvent()} onZonesConfirmed={jest.fn()} />);
    await screen.findByText('Starting zones');

    await user.click(within(rowFor('Alice')).getByRole('button', { name: 'Confirm for Alice' }));
    // Score arrives for Bob while Alice's POST is in flight.
    act(() => realtime.onChange?.());
    await waitFor(() => expect(getCount).toBe(2));

    await act(async () => { resolvePost(json(200, makePayload([aliceConfirmed, bobQualifying]))); });

    // Follow-up refresh picks up Bob's new score instead of dropping it.
    await waitFor(() => expect(within(rowFor('Bob')).getByRole('radio', { name: /Zone 3, 33 feet, suggested/ })).toBeChecked());
  });

  it('refreshes on window focus and visibilitychange to show another organizer confirmation', async () => {
    const user = userEvent.setup();
    const alice = makePlayer({ event_player_id: 'ep-a', player_name: 'Alice', suggested_zone: 2, current_zone: 2, revision: 'a-1' });
    const confirmedElsewhere = { ...alice, current_zone: 3, confirmed: true };
    const updatedAgain = { ...alice, current_zone: 1, confirmed: true };

    fetchMock
      .mockResolvedValueOnce(json(200, makePayload([alice])))
      .mockResolvedValueOnce(json(200, makePayload([confirmedElsewhere])))
      .mockResolvedValueOnce(json(200, makePayload([updatedAgain])));

    render(<StartingZonesCard event={makeEvent()} onZonesConfirmed={jest.fn()} />);
    await screen.findByText('Starting zones');
    await user.click(within(rowFor('Alice')).getByRole('radio', { name: /Zone 1/ }));

    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(await within(rowFor('Alice')).findByText('Confirmed')).toBeInTheDocument();
    expect(within(rowFor('Alice')).getByRole('radio', { name: /Zone 3/ })).toBeChecked();

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(within(rowFor('Alice')).getByRole('radio', { name: /Zone 1/ })).toBeChecked());
  });

  it('refetches after a distance save and drops unconfirmed picks only when a player row changed', async () => {
    const user = userEvent.setup();
    const alice = makePlayer({ event_player_id: 'ep-a', player_name: 'Alice', player_number: 1, suggested_zone: 2, revision: 'a-1' });
    const bob = makePlayer({ event_player_id: 'ep-b', player_name: 'Bob', player_number: 2, suggested_zone: 2, revision: 'b-1' });
    const newZones = [
      { zone: 1, distance_ft: 24 },
      { zone: 2, distance_ft: 28 },
      { zone: 3, distance_ft: 34 },
    ];
    const bobNewSuggestion = { ...bob, suggested_zone: 1 };

    fetchMock
      .mockResolvedValueOnce(json(200, makePayload([alice, bob])))
      .mockResolvedValueOnce(json(200, makePayload([alice, bobNewSuggestion], { zones: newZones })));

    const baseEvent = makeEvent();
    const { rerender } = render(
      <StartingZonesCard event={baseEvent} distanceSaves={0} onZonesConfirmed={jest.fn()} />
    );
    await screen.findByText('Starting zones');

    // Organizer picks Zone 3 for both Alice and Bob without confirming.
    await user.click(within(rowFor('Alice')).getByRole('radio', { name: /Zone 3/ }));
    await user.click(within(rowFor('Bob')).getByRole('radio', { name: /Zone 3/ }));

    // Tonight's zone distances are saved; event.players & qualification_distance_ft did not change.
    rerender(<StartingZonesCard event={baseEvent} distanceSaves={1} onZonesConfirmed={jest.fn()} />);

    await waitFor(() => expect(within(rowFor('Alice')).getByRole('radio', { name: /Zone 1, 24 feet/ })).toBeInTheDocument());
    // Alice's row did not change -> her unconfirmed pick (Zone 3) survives.
    expect(within(rowFor('Alice')).getByRole('radio', { name: /Zone 3, 34 feet/ })).toBeChecked();
    // Bob's suggested_zone changed -> his unconfirmed pick resets to the new suggestion (Zone 1).
    expect(within(rowFor('Bob')).getByRole('radio', { name: /Zone 1, 24 feet, suggested/ })).toBeChecked();
  });

  it('shows an error card with Try again when loading fails instead of hiding', async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(json(500, { error: 'Database unavailable' }))
      .mockResolvedValueOnce(json(200, makePayload([makePlayer({ player_name: 'Alice' })])));

    render(<StartingZonesCard event={makeEvent()} onZonesConfirmed={jest.fn()} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Database unavailable');
    expect(screen.getByText('Starting zones')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Alice' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps showing existing rows with a warning alert when a background refresh fails', async () => {
    const user = userEvent.setup();
    const alice = makePlayer({ player_name: 'Alice' });
    fetchMock
      .mockResolvedValueOnce(json(200, makePayload([alice])))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(json(200, makePayload([alice])));

    render(<StartingZonesCard event={makeEvent()} onZonesConfirmed={jest.fn()} />);
    expect(await screen.findByRole('link', { name: 'Alice' })).toBeInTheDocument();

    act(() => realtime.onChange?.());
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t refresh starting zones.');
    expect(screen.getByRole('link', { name: 'Alice' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('lets an organizer re-confirm a score-changed row with the new suggestion or their standing zone', async () => {
    const user = userEvent.setup();
    const changed = makePlayer({
      event_player_id: 'ep-1',
      player_name: 'Dan',
      current_zone: 2,
      suggested_zone: 3,
      confirmed: true,
      score_changed: true,
      revision: 'r-2',
    });
    const cleared = makePlayer({ ...changed, score_changed: false, current_zone: 2 });
    fetchMock
      .mockResolvedValueOnce(json(200, makePayload([changed])))
      .mockResolvedValueOnce(json(200, makePayload([cleared])))
      .mockResolvedValueOnce(json(200, makePayload([cleared])));

    render(<StartingZonesCard event={makeEvent()} onZonesConfirmed={jest.fn()} />);
    const row = within(await screen.findByRole('link', { name: 'Dan' }).then((el) => el.closest('li')!));
    expect(row.getByRole('radio', { name: /Zone 3, 33 feet, suggested/ })).toBeChecked();

    await user.click(row.getByRole('radio', { name: /Zone 2/ }));
    await user.click(row.getByRole('button', { name: 'Confirm for Dan' }));

    expect(await row.findByText('Confirmed')).toBeInTheDocument();
    expect(row.queryByText('Score changed')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/event/event-1/starting-zones',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          assignments: [{
            event_player_id: 'ep-1',
            zone: 2,
            revision: 'r-2',
            expected_zone: 2,
            expected_confirmed: true,
          }],
        }),
      })
    );
  });

  it('refreshes on qualification saves, payment saves, and roster changes', async () => {
    const p1 = makePlayer({ event_player_id: 'ep-1', player_name: 'Alice', putts_made: 10 });
    const p2 = makePlayer({ event_player_id: 'ep-1', player_name: 'Alice', putts_made: 12, revision: 'r-2' });
    const p3 = makePlayer({ event_player_id: 'ep-2', player_name: 'Bob', player_number: 2 });

    fetchMock
      .mockResolvedValueOnce(json(200, makePayload([p1])))
      .mockResolvedValueOnce(json(200, makePayload([p2])))
      .mockResolvedValueOnce(json(200, makePayload([p2, p3])))
      .mockResolvedValueOnce(json(200, makePayload([p2])));

    const baseEvent = makeEvent({
      players: [{ id: 'ep-1', payment_type: 'cash', zone: 2 }] as unknown as EventWithDetails['players'],
    });
    const { rerender } = render(
      <StartingZonesCard event={baseEvent} qualificationSaves={0} paymentSaves={0} onZonesConfirmed={jest.fn()} />
    );
    expect(await screen.findByText(/10 of 15 from 27 ft/)).toBeInTheDocument();

    rerender(
      <StartingZonesCard event={baseEvent} qualificationSaves={1} paymentSaves={0} onZonesConfirmed={jest.fn()} />
    );
    expect(await screen.findByText(/12 of 15 from 27 ft/)).toBeInTheDocument();

    rerender(
      <StartingZonesCard event={baseEvent} qualificationSaves={1} paymentSaves={1} onZonesConfirmed={jest.fn()} />
    );
    expect(await screen.findByRole('link', { name: 'Bob' })).toBeInTheDocument();

    const updatedRoster = makeEvent({
      players: [
        { id: 'ep-1', payment_type: 'cash', zone: 2 },
        { id: 'ep-3', payment_type: 'cash', zone: 2 },
      ] as unknown as EventWithDetails['players'],
    });
    rerender(
      <StartingZonesCard event={updatedRoster} qualificationSaves={1} paymentSaves={1} onZonesConfirmed={jest.fn()} />
    );
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Bob' })).not.toBeInTheDocument());
  });
});
