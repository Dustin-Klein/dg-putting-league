import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CreateEventDialog } from '../create-event-dialog';
import { EventsContent } from '../events-content';
import type { TemplateEvent } from '../create-event-wizard/repeat-event';
import { DEFAULT_EVENT_SETUP, type EventSetupContext } from '@/lib/utils/event-setup';

const push = jest.fn();
const refresh = jest.fn();
const scrollIntoView = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }) }));

jest.mock('@/components/ui/calendar', () => ({
  Calendar: ({ onSelect }: { onSelect: (date: Date) => void }) => (
    <button type="button" onClick={() => onSelect(new Date(2030, 0, 1))}>Jan 1 2030</button>
  ),
}));

const ZONES: EventSetupContext = {
  leagueHandicaps: true,
  zones: [
    { zone: 1, distance_ft: 21 },
    { zone: 2, distance_ft: 27 },
    { zone: 3, distance_ft: 33 },
  ],
  default_zone: 2,
};

const TEMPLATE: TemplateEvent = {
  ...DEFAULT_EVENT_SETUP,
  handicap_enabled: true,
  id: '11111111-1111-4111-8111-111111111111',
  event_date: '2026-11-10',
  location: 'Brewhouse',
  lane_count: 4,
  qualification_round_enabled: true,
  entry_fee_per_player: 10,
  admin_fee_per_player: 1,
  participant_count: 18,
};

let fetchMock: jest.Mock;

beforeAll(() => {
  // Radix Switch measures itself; jsdom has no ResizeObserver.
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = scrollIntoView;
});

beforeEach(() => {
  push.mockReset();
  refresh.mockReset();
  scrollIntoView.mockReset();
  fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'new-event' }) });
  global.fetch = fetchMock;
});

function postedBody() {
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('/api/league/league-1');
  return JSON.parse(init.body);
}

const next = () => fireEvent.click(screen.getByRole('button', { name: /^(Next|Review)/ }));

async function pickDate() {
  fireEvent.click(screen.getByRole('button', { name: 'Pick the event date' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Jan 1 2030' }));
}

describe('CreateEventDialog: guided steps', () => {
  it('asks only what applies and posts the same body as before', async () => {
    render(<CreateEventDialog leagueId="league-1" leagueName="Tuesday Night" />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));

    next();
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a date for the event');
    expect(screen.getByRole('heading', { name: 'When and where?' })).toBeInTheDocument();

    await pickDate();
    next();
    await screen.findByRole('heading', { name: 'How is the night played?' });
    expect(screen.getByText('How are teams formed?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Singles' }));
    expect(screen.queryByText('How are teams formed?')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Qualification frames' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /^Yes/ }));
    expect(screen.getByRole('group', { name: 'Qualification frames' })).toBeInTheDocument();

    next();
    await screen.findByRole('heading', { name: 'How long and how far?' });
    expect(screen.getByLabelText('Putt distance in feet')).toBeInTheDocument();

    next();
    await screen.findByRole('heading', { name: 'Any fees?' });
    fireEvent.change(screen.getByLabelText('Entry fee per player'), { target: { value: '10' } });

    next();
    await screen.findByRole('heading', { name: 'Ready to create' });
    expect(screen.getByText(/Singles · 5-frame qualification/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/event/new-event'));
    expect(refresh).toHaveBeenCalledTimes(1);
    const body = postedBody();
    expect(body).toMatchObject({
      event_date: '2030-01-01',
      location: null,
      lane_count: 1,
      putt_distance_ft: 15,
      qualification_round_enabled: true,
      qualification_frame_count: 5,
      bracket_frame_count: 5,
      double_grand_final: true,
      entry_fee_per_player: 10,
      admin_fees: null,
      admin_fee_per_player: null,
      team_size: 1,
      team_assignment: 'random_pairing',
    });
    expect(body.access_code).toMatch(/^[A-Z2-9]{6}$/);
    expect(body).not.toHaveProperty('copy_players_from_event_id');
    expect(body.handicap_enabled).toBe(false);
  });

  it('shows the zone ladder instead of a distance in a handicap league', async () => {
    render(<CreateEventDialog leagueId="league-1" handicap={ZONES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    await pickDate();
    next();
    await screen.findByRole('heading', { name: 'How is the night played?' });
    next();
    await screen.findByRole('heading', { name: 'How long and how far?' });
    expect(screen.queryByLabelText('Putt distance in feet')).not.toBeInTheDocument();
    const ladder = screen.getByRole('list', { name: 'Zone distances' });
    expect(within(ladder).getByText('27 ft')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /From handicap zones/ })).toBeChecked();
    expect(screen.getByRole('link', { name: /Handicap settings/ })).toHaveAttribute('target', '_blank');
  });

  it('lets a handicap league run one distance for everyone', async () => {
    render(<CreateEventDialog leagueId="league-1" handicap={ZONES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    await pickDate();
    next();
    await screen.findByRole('heading', { name: 'How is the night played?' });
    next();
    await screen.findByRole('heading', { name: 'How long and how far?' });
    fireEvent.click(screen.getByRole('radio', { name: /One distance for everyone/ }));
    expect(screen.queryByRole('list', { name: 'Zone distances' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Putt distance in feet'), { target: { value: '20' } });
    next();
    await screen.findByRole('heading', { name: 'Any fees?' });
    next();
    await screen.findByRole('heading', { name: 'Ready to create' });
    expect(screen.getByText(/20 ft for everyone/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(postedBody()).toMatchObject({ handicap_enabled: false, putt_distance_ft: 20 });
  });

  it('asks for one qualifying distance on a zone night, starting from the starting zone', async () => {
    render(<CreateEventDialog leagueId="league-1" handicap={ZONES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    await pickDate();
    next();
    await screen.findByRole('heading', { name: 'How is the night played?' });
    const yes = () => screen.getByRole('radio', { name: /^Yes/ });
    expect(yes()).toHaveAccessibleName(/Scores set Pool A and Pool B, and seeds\. New players also get a suggested zone\.$/);
    fireEvent.click(screen.getByRole('radio', { name: 'Singles' }));
    expect(yes()).toHaveAccessibleName(/Scores set seeds\. New players also get a suggested zone\.$/);

    next();
    await screen.findByRole('heading', { name: 'How long and how far?' });
    const distance = () => screen.queryByLabelText('Qualifying distance in feet');
    expect(distance()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(await screen.findByRole('radio', { name: /^Yes/ }));
    next();
    await screen.findByRole('heading', { name: 'How long and how far?' });
    expect(distance()).toHaveValue(27);

    fireEvent.click(screen.getByRole('radio', { name: /One distance for everyone/ }));
    expect(distance()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('heading', { name: 'How is the night played?' });
    expect(yes()).toHaveAccessibleName(/Scores set seeds\.$/);
    next();
    await screen.findByRole('heading', { name: 'How long and how far?' });
    fireEvent.change(screen.getByLabelText('Putt distance in feet'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('radio', { name: /From handicap zones/ }));
    expect(distance()).toHaveValue(27);

    for (const bad of ['', '0', '1000', '27.125']) {
      fireEvent.change(distance()!, { target: { value: bad } });
      next();
      expect(await screen.findByRole('alert')).toHaveTextContent('Enter a qualifying distance from 0.01 to 999.99 ft');
      await waitFor(() => expect(distance()).toHaveFocus());
      expect(distance()).toHaveAccessibleDescription(/Enter a qualifying distance/);
      expect(scrollIntoView.mock.contexts.at(-1)).toBe(screen.getByRole('alert'));
      act(() => distance()!.blur());
    }
    fireEvent.change(distance()!, { target: { value: '29' } });
    expect(screen.queryByText(/New players start in Zone 2/)).not.toBeInTheDocument();
    fireEvent.change(distance()!, { target: { value: '31.25' } });
    expect(screen.getByText(/New players start in Zone 2, at 27 ft/)).toBeInTheDocument();
    for (const heading of ['Any fees?', 'Ready to create']) {
      next();
      await screen.findByRole('heading', { name: heading });
    }
    expect(screen.getByText('Singles · 5-frame qualification from 31.25 ft')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(postedBody()).toMatchObject({ handicap_enabled: true, qualification_distance_ft: 31.25 });
  });

  it('ignores a cleared qualifying distance once the night no longer asks for it', async () => {
    render(<CreateEventDialog leagueId="league-1" templateEvent={TEMPLATE} handicap={ZONES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    next();
    fireEvent.click(await screen.findByRole('button', { name: /^Qualifying distance: 27 ft/ }));
    fireEvent.change(await screen.findByLabelText('Qualifying distance in feet'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: /^Qualifying distance: no distance set/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a qualifying distance');
    const token = screen.getByRole('button', { name: /^Qualifying distance: no distance set/ });
    await waitFor(() => expect(token).toHaveFocus());
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(screen.getByRole('alert'));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(token);
    expect(await screen.findByLabelText('Qualifying distance in feet')).toBeInvalid();
    expect(screen.getAllByText(/Enter a qualifying distance/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    fireEvent.click(screen.getByRole('button', { name: /^Putt distance: each player's/ }));
    fireEvent.click(await screen.findByRole('radio', { name: /One distance for everyone/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(postedBody()).not.toHaveProperty('qualification_distance_ft');
  });

  it('checks the putt distance only while the night uses it', async () => {
    render(<CreateEventDialog leagueId="league-1" handicap={ZONES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    await pickDate();
    next();
    await screen.findByRole('heading', { name: 'How is the night played?' });
    next();
    await screen.findByRole('heading', { name: 'How long and how far?' });
    fireEvent.click(screen.getByRole('radio', { name: /One distance for everyone/ }));
    for (const bad of ['1000', '27.125', '']) {
      fireEvent.change(screen.getByLabelText('Putt distance in feet'), { target: { value: bad } });
      next();
      expect(await screen.findByRole('alert')).toHaveTextContent('Enter a putt distance from 0.01 to 999.99 ft, with up to 2 decimals');
      await waitFor(() => expect(screen.getByLabelText('Putt distance in feet')).toHaveFocus());
      act(() => screen.getByLabelText('Putt distance in feet').blur());
    }
    fireEvent.click(screen.getByRole('radio', { name: /From handicap zones/ }));
    for (const heading of ['Any fees?', 'Ready to create']) {
      next();
      await screen.findByRole('heading', { name: heading });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(postedBody()).toMatchObject({ handicap_enabled: true, putt_distance_ft: 15 });
  });

  it('explains a cleared putt distance on a copied night, and drops it with zones', async () => {
    const template = { ...TEMPLATE, handicap_enabled: false, putt_distance_ft: 20 };
    render(<CreateEventDialog leagueId="league-1" templateEvent={template} handicap={ZONES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    next();
    fireEvent.click(await screen.findByRole('button', { name: /^Putt distance: 20 ft/ }));
    fireEvent.change(await screen.findByLabelText('Putt distance in feet'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a putt distance');
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /^Putt distance: no distance set/ }));
    fireEvent.click(await screen.findByRole('radio', { name: /From handicap zones/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(postedBody()).toMatchObject({ handicap_enabled: true, putt_distance_ft: 15, qualification_distance_ft: 27 });
  });

  it('rechecks a refused field as it changes, and only that field', async () => {
    render(<CreateEventDialog leagueId="league-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    next();
    await screen.findByText('Choose a date for the event');
    await pickDate();
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    for (const heading of ['How is the night played?', 'How long and how far?', 'Any fees?']) {
      next();
      await screen.findByRole('heading', { name: heading });
    }

    const fee = screen.getByLabelText('Entry fee per player');
    const type = async (input: HTMLElement, value: string) => {
      await act(async () => { fireEvent.change(input, { target: { value } }); });
    };
    await type(fee, '-5');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    next();
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't be negative");
    await waitFor(() => expect(fee).toHaveFocus());

    fireEvent.click(screen.getByRole('switch', { name: /Admin fees/ }));
    const adminFee = screen.getByLabelText('Per player');
    adminFee.focus();
    await type(adminFee, '-1');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    await type(fee, '-2');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await type(fee, '5');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(adminFee).toHaveFocus();
  });

  it('drops admin fee errors when admin fees are turned off', async () => {
    render(<CreateEventDialog leagueId="league-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    await pickDate();
    for (const heading of ['How is the night played?', 'How long and how far?', 'Any fees?']) {
      next();
      await screen.findByRole('heading', { name: heading });
    }
    const adminFees = screen.getByRole('switch', { name: /Admin fees/ });
    fireEvent.click(adminFees);
    fireEvent.change(screen.getByLabelText('Per player'), { target: { value: '-1' } });
    fireEvent.change(screen.getByLabelText('Per event'), { target: { value: '-1' } });
    next();
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    fireEvent.click(adminFees);
    fireEvent.click(adminFees);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Per player')).toHaveValue(null);
    expect(screen.getByLabelText('Per event')).toHaveValue(null);
  });

  it('drops an admin fee error from the sentence when admin fees are turned off', async () => {
    render(<CreateEventDialog leagueId="league-1" templateEvent={TEMPLATE} handicap={ZONES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    next();
    fireEvent.click(await screen.findByRole('button', { name: /^Admin fees: / }));
    fireEvent.change(await screen.findByLabelText('Per player'), { target: { value: '-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't be negative");
    fireEvent.click(screen.getByRole('button', { name: /^Admin fees: / }));
    fireEvent.click(await screen.findByRole('switch', { name: /Admin fees/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(postedBody()).toMatchObject({ admin_fee_per_player: null, admin_fees: null });
  });

  it.each([
    ['the entry fee when it stands in for admin fees', null, /^Entry fee: No entry fee/],
    ['admin fees when they have their own place', 10, /^Admin fees: /],
  ])('ties an admin fee error in the sentence to %s', async (_name, entryFee, token) => {
    render(
      <CreateEventDialog
        leagueId="league-1"
        templateEvent={{ ...TEMPLATE, entry_fee_per_player: entryFee, admin_fee_per_player: 1 }}
        handicap={ZONES}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    next();
    fireEvent.click(await screen.findByRole('button', { name: token }));
    fireEvent.change(await screen.findByLabelText('Per player'), { target: { value: '-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));

    expect(await screen.findAllByText("Can't be negative")).toHaveLength(1);
    await waitFor(() => expect(screen.getByRole('button', { name: token })).toHaveFocus());
    const described = screen.getAllByRole('button').filter((button) => button.hasAttribute('aria-describedby'));
    expect(described).toEqual([screen.getByRole('button', { name: token })]);
    expect(described[0]).toHaveAccessibleDescription("Can't be negative");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns to review with the server error', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'An event with this access code already exists' }) });
    render(<CreateEventDialog leagueId="league-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    await pickDate();
    for (const heading of ['How is the night played?', 'How long and how far?', 'Any fees?', 'Ready to create']) {
      next();
      await screen.findByRole('heading', { name: heading });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    expect(await screen.findByText('An event with this access code already exists')).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});

describe('CreateEventDialog: repeat last event', () => {
  it('creates a copy of the last event in two clicks', async () => {
    render(
      <CreateEventDialog leagueId="league-1" templateEvent={TEMPLATE} completedEvents={[TEMPLATE]} handicap={ZONES} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    expect(await screen.findByText('Same as last event')).toBeInTheDocument();
    expect(screen.getByLabelText('Also add its 18 players')).toBeChecked();
    const dates = within(screen.getByRole('radiogroup', { name: 'Event date' })).getAllByRole('radio');
    expect(dates).toHaveLength(2);
    expect(dates[0]).toBeChecked();

    next();
    expect(await screen.findByText(/tap anything underlined/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Lanes: 4 lanes/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Qualifying distance: 27 ft/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Putt distance: each player's handicap zone/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(push).toHaveBeenCalled());
    const body = postedBody();
    expect(body).toMatchObject({
      location: 'Brewhouse',
      lane_count: 4,
      qualification_round_enabled: true,
      entry_fee_per_player: 10,
      admin_fee_per_player: 1,
      handicap_enabled: true,
      copy_players_from_event_id: TEMPLATE.id,
    });
    // Next Tuesday on or after today.
    expect(new Date(`${body.event_date}T00:00:00`).getDay()).toBe(2);
  });

  it('can drop the players and edit a value in place', async () => {
    render(<CreateEventDialog leagueId="league-1" templateEvent={TEMPLATE} completedEvents={[TEMPLATE]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    next();
    await screen.findByText(/tap anything underlined/);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    fireEvent.click(screen.getByRole('button', { name: /^Lanes: 4 lanes/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'More lanes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('button', { name: /^Lanes: 5 lanes/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const body = postedBody();
    expect(body.lane_count).toBe(5);
    expect(body).not.toHaveProperty('copy_players_from_event_id');
  });

  it('repeats a one-distance night as one distance', async () => {
    render(
      <CreateEventDialog
        leagueId="league-1"
        templateEvent={{ ...TEMPLATE, handicap_enabled: false, putt_distance_ft: 20 }}
        handicap={ZONES}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    expect(await screen.findByText('20 ft for everyone')).toBeInTheDocument();
    next();
    expect(await screen.findByRole('button', { name: /^Putt distance: 20 ft for everyone/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(postedBody()).toMatchObject({ handicap_enabled: false, putt_distance_ft: 20 });
  });

  it.each([
    ['keeps the shared distance of a zone night', { qualification_distance_ft: 24.5 }, 24.5],
    ['uses the starting zone for an older zone night', { qualification_distance_ft: null }, 27],
  ])('%s', async (_name, overrides, expected) => {
    render(<CreateEventDialog leagueId="league-1" templateEvent={{ ...TEMPLATE, ...overrides }} handicap={ZONES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    expect(await screen.findByText(`5-frame qualification from ${expected} ft`)).toBeInTheDocument();
    next();
    await screen.findByRole('button', { name: new RegExp(`^Qualifying distance: ${expected} ft`) });
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(postedBody()).toMatchObject({ handicap_enabled: true, qualification_distance_ft: expected });
  });

  it('switches a copied one-distance night to zones with the starting zone distance', async () => {
    const template = { ...TEMPLATE, handicap_enabled: false, putt_distance_ft: 20, qualification_distance_ft: 20 };
    render(<CreateEventDialog leagueId="league-1" templateEvent={template} handicap={ZONES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    next();
    fireEvent.click(await screen.findByRole('button', { name: /^Putt distance: 20 ft/ }));
    fireEvent.click(await screen.findByRole('radio', { name: /From handicap zones/ }));
    expect(screen.getByLabelText('Qualifying distance in feet')).toHaveValue(27);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(postedBody()).toMatchObject({ handicap_enabled: true, qualification_distance_ft: 27 });
  });

  it('falls through to the guided steps from scratch', async () => {
    render(<CreateEventDialog leagueId="league-1" templateEvent={TEMPLATE} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Set up from scratch/ }));
    next();
    expect(await screen.findByRole('heading', { name: 'When and where?' })).toBeInTheDocument();
    expect(screen.getByLabelText('Location (optional)')).toHaveValue('Brewhouse');
  });

  it.each([
    [true, 'plan_needed', null, /no free nights left\. You need coverage to create another night in any league you own\./],
    [true, 'date_out_of_range', '2999-12-31', /^Your plan only covers nights through Dec 31, 2999\./],
    [true, 'date_out_of_range', '2020-12-31', /no free nights left/],
    [false, 'no_owner', null, /Ask a site admin to assign an owner/],
    [false, 'plan_needed', null, /^You can’t add this night\. The league owner’s plan doesn’t cover it\. Ask them to update it\.$/],
    [false, 'date_out_of_range', '2999-12-31', /^New nights here are covered through Dec 31, 2999\. Choose an earlier date\.$/],
    [false, 'date_out_of_range', '2020-12-31', /^You can’t add this night\. The league owner’s plan doesn’t cover it\. Ask them to update it\.$/],
  ])('keeps the form (owner %s) after a %s refusal (%s) and updates the page once it closes', async (ownsPlan, reason, latestDate, message) => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'Needs coverage', details: { code: 'coverage_required', reason, latestDate } }),
    });
    render(<CreateEventDialog leagueId="league-1" templateEvent={TEMPLATE} ownsPlan={ownsPlan} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    next();
    await screen.findByText(/tap anything underlined/);
    fireEvent.change(screen.getByLabelText('Scoring code'), { target: { value: 'KEEP42' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    if (ownsPlan) {
      const link = screen.getByRole('link', { name: /See your plan/ });
      expect(link).toHaveAttribute('href', '/admin/leagues#plan');
      expect(link).toHaveAttribute('target', '_blank');
    } else {
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    }
    expect(screen.getByLabelText('Scoring code')).toHaveValue('KEEP42');
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

it.each([[true], [false]])('links a refusal in a league with no events to the plan only for its owner (%s)', async isOwner => {
  fetchMock.mockResolvedValue({
    ok: false,
    json: async () => ({ details: { code: 'coverage_required', reason: 'plan_needed', latestDate: null } }),
  });
  const own = isOwner ? { comp: null, used: 2, utcToday: '2027-01-01' } : null;
  render(
    <EventsContent
      league={{ name: 'Tuesday Putts' }}
      events={[]}
      leagueId="league-1"
      isAdmin
      canManageAdmins={isOwner}
      plan={{ blocked: 'plan', own }}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Create Event' }));
  await pickDate();
  for (const heading of ['How is the night played?', 'How long and how far?', 'Any fees?', 'Ready to create']) {
    next();
    await screen.findByRole('heading', { name: heading });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(isOwner ? /no free nights left/ : /league owner’s plan/);
  expect(screen.queryAllByRole('link', { name: /See your plan/ })).toHaveLength(isOwner ? 1 : 0);
});
