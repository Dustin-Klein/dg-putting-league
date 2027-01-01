import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EventWithDetails } from '@/lib/types/event';
import type { EntryQualification } from '@/lib/types/qualification';
import { PlayerManagement } from '../player-management';

jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const channel = { on: () => channel, subscribe: () => channel, unsubscribe: jest.fn() };
    return { channel: () => channel };
  },
}));
jest.mock('../event-handicap', () => ({ EntryZoneCell: () => null, ZoneLadderChip: () => null }));

const ENTRY_URL = '/api/event/event-1/entries/entry-1/qualification';

function event(overrides: Record<string, unknown> = {}, payment: string | null = 'cash') {
  return {
    id: 'event-1', league_id: 'league-1', status: 'pre-bracket', qualification_round_enabled: true,
    handicap_enabled: false, team_size: 2, team_assignment: 'random_pairing',
    players: [{
      id: 'entry-1', event_id: 'event-1', player_id: 'p1', created_at: '2026-10-08T00:00:00Z', payment_type: payment,
      player: { id: 'p1', full_name: 'Jo Putter', player_number: 3, default_pool: 'B' },
    }],
    ...overrides,
  } as unknown as EventWithDetails;
}

/** A server holding Jo's putts; `roundExists` says whether anybody has opened scoring. */
function serve(putts: Record<number, number>, { roundExists = true, distance = 27 as number | null } = {}) {
  const server = { putts: { ...putts }, roundExists, distance, refuse: null as null | { status: number; error: string } };
  const earned = (made: number) => (made === 3 ? 4 : made);
  const view = (): EntryQualification => ({
    event_player_id: 'entry-1', frame_count: 3, bonus_point_enabled: true,
    qualification_distance_ft: server.distance, putt_distance_ft: server.distance ?? 21,
    frames: Object.entries(server.putts).map(([frame, made]) => ({
      frame_number: Number(frame), putts_made: made, points_earned: earned(made),
    })),
  });
  const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
  const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
    if (url === ENTRY_URL && init?.method === 'PUT') {
      if (server.refuse) return json(server.refuse.status, { error: server.refuse.error });
      const { frames } = JSON.parse(init.body as string);
      for (const frame of frames) {
        if ((server.putts[frame.frame_number] ?? null) !== frame.expected_putts_made) return json(409, { error: 'Scores changed' });
      }
      for (const frame of frames) server.putts[frame.frame_number] = frame.putts_made;
      server.roundExists = true;
      return json(200, view());
    }
    if (url === ENTRY_URL) return json(200, view());
    const done = Object.keys(server.putts).length;
    return json(200, {
      players: server.roundExists ? [{
        event_player_id: 'entry-1', frames_completed: done, total_frames_required: 3,
        total_points: Object.values(server.putts).reduce((sum, made) => sum + earned(made), 0), is_complete: done === 3,
      }] : [],
    });
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  const sent = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT').map(([, init]) => JSON.parse(init!.body as string));
  return { server, sent };
}

const trigger = (name = /^Edit qualification score for Jo Putter/) => screen.findByRole('button', { name });
async function openEditor(name?: RegExp) {
  await userEvent.click(await trigger(name));
  const dialog = await screen.findByRole('dialog', { name: 'Edit qualification score' });
  await within(dialog).findByText('Frame 1');
  return within(dialog);
}
const pick = (dialog: ReturnType<typeof within>, frame: number, putts: number) => userEvent.click(
  within(dialog.getByRole('radiogroup', { name: `Putts made, frame ${frame}` })).getByRole('radio', { name: new RegExp(`^${putts} putts made`) })
);

it('corrects a finished player: only the changed frame is sent and the list shows the new total', async () => {
  const { sent } = serve({ 1: 2, 2: 1, 3: 3 });
  const onQualificationSaved = jest.fn();
  render(<PlayerManagement event={event()} isAdmin onQualificationSaved={onQualificationSaved} />);

  const dialog = await openEditor(/: 3 of 3 frames, 7 points$/);
  expect(dialog.getByText('Jo Putter · 3 frames from 27 ft')).toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'Save score' })).toBeDisabled();
  await pick(dialog, 2, 3);
  expect(dialog.getByText('10')).toBeInTheDocument();
  expect(dialog.getByText('was 7')).toBeInTheDocument();
  await userEvent.click(dialog.getByRole('button', { name: 'Save score' }));

  expect(await trigger(/: 3 of 3 frames, 10 points$/)).toHaveTextContent('3/310pts');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(sent()).toEqual([{ frames: [{ frame_number: 2, putts_made: 3, expected_putts_made: 1 }], qualification_distance_ft: 27 }]);
  expect(onQualificationSaved).toHaveBeenCalledTimes(1);
});

it('enters frames for a paid player before anybody has opened scoring', async () => {
  serve({}, { roundExists: false, distance: null });
  render(<PlayerManagement event={event()} isAdmin />);
  expect(await trigger()).toHaveTextContent('-');

  const dialog = await openEditor();
  for (const frame of [1, 2, 3]) await pick(dialog, frame, 0);
  expect(dialog.getByText('3 of 3 frames')).toBeInTheDocument();
  await userEvent.click(dialog.getByRole('button', { name: 'Save score' }));
  expect(await trigger(/: 3 of 3 frames, 0 points$/)).toBeInTheDocument();
});

it('explains a changed distance and reloads the scores', async () => {
  const { server, sent } = serve({});
  render(<PlayerManagement event={event()} isAdmin />);
  const dialog = await openEditor();
  await pick(dialog, 1, 2);
  server.refuse = { status: 409, error: 'Everyone now putts from 24 ft.' };
  server.distance = 24;
  await userEvent.click(dialog.getByRole('button', { name: 'Save score' }));

  expect(await dialog.findByText('Jo Putter · 3 frames from 24 ft')).toBeInTheDocument();
  expect(dialog.getByRole('alert')).toHaveTextContent('Everyone now putts from 24 ft.');
  server.refuse = null;
  await pick(dialog, 1, 2);
  await userEvent.click(dialog.getByRole('button', { name: 'Save score' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(sent().at(-1).qualification_distance_ft).toBe(24);
});

it('shows a score recorded while the editor was open instead of overwriting it', async () => {
  const { server, sent } = serve({ 1: 2 });
  render(<PlayerManagement event={event()} isAdmin />);
  const dialog = await openEditor();
  await pick(dialog, 2, 3);
  server.putts[2] = 0;
  await userEvent.click(dialog.getByRole('button', { name: 'Save score' }));

  expect(await dialog.findByText('2 of 3 frames')).toBeInTheDocument();
  expect(dialog.getByRole('alert')).toHaveTextContent('Scores changed');
  expect(within(dialog.getByRole('radiogroup', { name: 'Putts made, frame 2' })).getByRole('radio', { checked: true }))
    .toHaveAccessibleName(/^0 putts made/);
  expect(server.putts).toEqual({ 1: 2, 2: 0 });

  await pick(dialog, 2, 3);
  await userEvent.click(dialog.getByRole('button', { name: 'Save score' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(sent().map(({ frames }) => frames[0].expected_putts_made)).toEqual([null, 0]);
});

it('keeps the picked scores when a save fails', async () => {
  const { server } = serve({ 1: 1 });
  render(<PlayerManagement event={event()} isAdmin />);
  const dialog = await openEditor();
  await pick(dialog, 1, 3);
  server.refuse = { status: 400, error: 'Event is not accepting qualification scores' };
  await userEvent.click(dialog.getByRole('button', { name: 'Save score' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent('Event is not accepting qualification scores');
  expect(dialog.getByRole('radio', { name: /^3 putts made/, checked: true })).toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'Save score' })).toBeEnabled();
});

it.each<[string, EventWithDetails, boolean, string]>([
  ['an unpaid player', event({}, null), true, 'Pay to qualify'],
  ['a substituted-out player', event({ substituted_out_ids: ['entry-1'] }), true, '1/3'],
  ['a viewer who is not an admin', event(), false, '1/3'],
])('offers no edit for %s', async (_case, shown, isAdmin, text) => {
  serve({ 1: 1 });
  render(<PlayerManagement event={shown} isAdmin={isAdmin} />);
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Edit qualification score/ })).not.toBeInTheDocument();
});
