import { saveDeletionCopy } from '@/lib/repositories/deletion-copy-repository.db';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '@/lib/errors';
import { createMockEvent, createMockEventPlayers, createMockEventWithDetails, createMockUser } from './test-utils';

jest.mock('@/lib/services/auth', () => ({
  authorizeEventAdmin: jest.fn(),
  authorizeEventView: jest.fn(),
  authorizeLeagueAdmin: jest.fn(),
}));
jest.mock('@/lib/repositories/deletion-copy-repository.db', () => ({ saveDeletionCopy: jest.fn() }));
jest.mock('@/lib/repositories/league-repository.db', () => ({ getLeagueById: async () => ({ name: 'League' }) }));
jest.mock('@/lib/repositories/event-repository.db', () => ({
  getEventWithPlayers: jest.fn(), getEventAccessCode: jest.fn(), getReopenedTeamDraft: jest.fn(), getNewEventPlayerIds: jest.fn(async () => []), getEventsByLeagueId: jest.fn(),
  isAccessCodeUnique: jest.fn(), getEventLeagueId: jest.fn(), createEvent: jest.fn(),
  copyEventPlayers: jest.fn(), deleteEvent: jest.fn(), getQualificationRound: jest.fn(),
  getQualificationFrameCounts: jest.fn(), getEventById: jest.fn(), updateEvent: jest.fn(),
  updateEventPayouts: jest.fn(), getEventBracketConfig: jest.fn(), updateEventSettings: jest.fn(),
  getChildEvents: jest.fn(async () => []), getEventLink: jest.fn(),
  lockEventRows: jest.fn(async () => [{ id: 'event-1', parent_event_id: null }]),
  lockEventMatchesAndLanes: jest.fn(),
}));
jest.mock('@/lib/repositories/frame-repository.db', () => ({
  getUnlinkedMatchFrameIdsForEvent: jest.fn(async () => []),
  deleteEmptyUnlinkedMatchFrames: jest.fn(),
}));
jest.mock('@/lib/repositories/handicap-repository.db', () => ({
  getLeagueHandicapSettings: jest.fn(async () => null),
  getLeagueZones: jest.fn(async () => []),
  getEventZoneDistances: jest.fn(async () => []),
  replaceEventZoneDistances: jest.fn(),
}));
jest.mock('@/lib/services/handicap/snapshot', () => ({ refreshEntrySnapshots: jest.fn() }));
jest.mock('@/lib/services/handicap/evaluate', () => ({ evaluateEventHandicaps: jest.fn(async () => null) }));
jest.mock('@/lib/db/tx', () => ({
  withTransaction: jest.fn(async (pg, fn) => fn(pg)),
  lockEvent: jest.fn(),
  lockEvents: jest.fn(),
  lockLeagueHandicap: jest.fn(),
}));
jest.mock('next/navigation', () => ({ redirect: jest.fn() }));
jest.mock('@/lib/repositories/event-player-repository.db', () => ({
  ...jest.requireActual('@/lib/repositories/event-player-repository.db'),
  getPfaScoresBulk: jest.fn(async () => new Map()),
}));
jest.mock('@/lib/repositories/bracket-repository.db', () => ({
  ...jest.requireActual('@/lib/repositories/bracket-repository.db'),
  getBracketProgressRows: jest.fn(async () => new Map()),
}));
jest.mock('@/lib/repositories/lane-repository.db', () => ({
  ...jest.requireActual('@/lib/repositories/lane-repository.db'),
  getBorrowedLaneLabels: jest.fn(async () => new Map()),
}));
jest.mock('@/lib/services/lane', () => ({ autoAssignLanesTx: jest.fn(), lendLanesTx: jest.fn(), returnAllLanesTx: jest.fn() }));

import { authorizeEventAdmin, authorizeEventView, authorizeLeagueAdmin } from '@/lib/services/auth';
import * as eventDb from '@/lib/repositories/event-repository.db';
import * as handicapDb from '@/lib/repositories/handicap-repository.db';
import * as bracketDb from '@/lib/repositories/bracket-repository.db';
import * as laneDb from '@/lib/repositories/lane-repository.db';
import { lockEvents, lockLeagueHandicap } from '@/lib/db/tx';
import { returnAllLanesTx } from '@/lib/services/lane';
import {
  createEvent, deleteEvent, getEventForViewer, getEventPayouts, getEventsByLeagueId, getEventWithPlayers,
  previewTeams, updateEvent, updateEventSettings, validateEventStatusTransition,
} from '../event/event-service';
import { requireEventAdmin } from '@/lib/services/auth/require-event-admin';

describe('event service Drizzle port', () => {
  const pg = { kind: 'pg' };
  const user = createMockUser();

  beforeEach(() => {
    jest.clearAllMocks();
    (authorizeEventAdmin as jest.Mock).mockResolvedValue({ user, pg });
    (authorizeLeagueAdmin as jest.Mock).mockResolvedValue({ user, pg });
    (authorizeEventView as jest.Mock).mockResolvedValue({ user: null, event: {}, isAdmin: false, pg });
  });

  it('returns the database client from event-admin authorization', async () => {
    await expect(requireEventAdmin('event-1')).resolves.toEqual({ pg, user });
    expect(authorizeEventAdmin).toHaveBeenCalledWith('event-1');
  });

  it('authorizes an event read once and hides payment type from non-admins', async () => {
    const event = createMockEventWithDetails({ id: 'event-1' });
    (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue(event);
    await expect(getEventWithPlayers('event-1')).resolves.toBe(event);
    expect(authorizeEventView).toHaveBeenCalledTimes(1);
    expect(authorizeEventView).toHaveBeenCalledWith('event-1', 'event');
    expect(eventDb.getEventWithPlayers).toHaveBeenCalledWith(pg, 'event-1', { includePaymentType: false });
  });

  it('does not query event details when event-view authorization fails', async () => {
    (authorizeEventView as jest.Mock).mockRejectedValue(new NotFoundError('Event not found'));
    await expect(getEventWithPlayers('event-1')).rejects.toThrow(NotFoundError);
    expect(eventDb.getEventWithPlayers).not.toHaveBeenCalled();
  });

  it('does not query viewer fields when event-view authorization fails', async () => {
    (authorizeEventView as jest.Mock).mockRejectedValue(new NotFoundError('Event not found'));
    await expect(getEventForViewer('event-1')).rejects.toThrow(NotFoundError);
    expect(eventDb.getEventWithPlayers).not.toHaveBeenCalled();
    expect(eventDb.getEventAccessCode).not.toHaveBeenCalled();
  });

  it('includes admin-only fields using the same viewer authorization result', async () => {
    const event = createMockEventWithDetails({ id: 'event-1' });
    (authorizeEventView as jest.Mock).mockResolvedValue({ user, event: {}, isAdmin: true, pg });
    (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue(event);
    (eventDb.getEventAccessCode as jest.Mock).mockResolvedValue('secret1');
    await expect(getEventForViewer('event-1')).resolves.toMatchObject({ access_code: 'secret1', viewer_is_admin: true });
    expect(authorizeEventView).toHaveBeenCalledTimes(1);
    expect(eventDb.getEventWithPlayers).toHaveBeenCalledWith(pg, 'event-1', { includePaymentType: true });
  });

  it('flags first-time league players for admins only', async () => {
    const players = createMockEventPlayers(2, 'event-1');
    (authorizeEventView as jest.Mock).mockResolvedValue({ user, event: {}, isAdmin: true, pg });
    (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue(createMockEventWithDetails({ id: 'event-1' }, players));
    (eventDb.getNewEventPlayerIds as jest.Mock).mockResolvedValue([players[1].id]);
    const result = await getEventForViewer('event-1');
    expect(result.players.map((player) => player.is_new)).toEqual([false, true]);

    (authorizeEventView as jest.Mock).mockResolvedValue({ user, event: {}, isAdmin: false, pg });
    (eventDb.getNewEventPlayerIds as jest.Mock).mockClear();
    const publicResult = await getEventForViewer('event-1');
    expect(eventDb.getNewEventPlayerIds).not.toHaveBeenCalled();
    expect(publicResult.players.every((player) => player.is_new === undefined)).toBe(true);
  });

  it('leaves substitutes who took a player’s place out of the payout count and per-player fees', async () => {
    const players = createMockEventPlayers(5, 'event-1');
    Object.assign(players[4], { payment_type: 'waived', counts_toward_payout: false });
    (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue(
      createMockEventWithDetails({ id: 'event-1', entry_fee_per_player: 10, admin_fee_per_player: 1 } as never, players)
    );
    const payouts = await getEventPayouts('event-1');
    expect(payouts).toMatchObject({ player_count: 4, total_pot: 40 });
    expect(payouts!.payouts.reduce((sum, p) => sum + p.amount, 0)).toBe(36);
  });

  it('gives admins the kept teams while registration is reopened', async () => {
    (authorizeEventView as jest.Mock).mockResolvedValue({ user, event: {}, isAdmin: true, pg });
    (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue(createMockEventWithDetails({ id: 'event-1', status: 'pre-bracket' }));
    (eventDb.getReopenedTeamDraft as jest.Mock).mockResolvedValue([
      { seed: 1, members: [{ event_player_id: 'ep-1', slot: 1, pool: 'A' }, { event_player_id: 'ep-2', slot: 2, pool: 'B' }] },
    ]);
    await expect(getEventForViewer('event-1')).resolves.toMatchObject({ kept_teams: [['ep-1', 'ep-2']] });
  });

  describe('previewTeams zones', () => {
    function handicapEvent() {
      const players = createMockEventPlayers(2, 'event-1').map((player, i) =>
        i === 0 ? { ...player, zone: 3, putt_distance_ft: 33 } : { ...player, zone: null });
      return createMockEventWithDetails({ status: 'pre-bracket', team_size: 2, team_assignment: 'manual' }, players);
    }

    it("gives each previewed player their entry's zone", async () => {
      (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue(handicapEvent());
      (eventDb.getReopenedTeamDraft as jest.Mock).mockResolvedValue(null);
      const preview = await previewTeams('event-1');
      expect(preview.players).toEqual([
        expect.objectContaining({ eventPlayerId: 'event-player-1', zone: 3, puttDistanceFt: 33 }),
        expect.objectContaining({ eventPlayerId: 'event-player-2', zone: null }),
      ]);
    });

    it('gives zones with kept teams after registration was reopened', async () => {
      (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue(handicapEvent());
      (eventDb.getReopenedTeamDraft as jest.Mock).mockResolvedValue([
        { seed: 1, members: [{ event_player_id: 'event-player-1', slot: 1, pool: null }, { event_player_id: 'event-player-2', slot: 2, pool: null }] },
      ]);
      const preview = await previewTeams('event-1');
      expect(preview.keptTeamCount).toBe(1);
      expect(preview.players).toContainEqual(expect.objectContaining({ eventPlayerId: 'event-player-1', zone: 3, puttDistanceFt: 33 }));
    });
  });

  describe('previewTeams payment', () => {
    function eventWithPayments(...payments: Array<'cash' | null>) {
      const players = createMockEventPlayers(payments.length, 'event-1').map((player, i) => ({ ...player, payment_type: payments[i] }));
      return createMockEventWithDetails({ status: 'pre-bracket', team_size: 2, team_assignment: 'manual' }, players);
    }

    it('omits substituted-out entries from manual teams and validates only eligible players', async () => {
      const event = { ...eventWithPayments('cash', 'cash', 'cash'), substituted_out_ids: ['event-player-2'] };
      (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue(event);
      (eventDb.getReopenedTeamDraft as jest.Mock).mockResolvedValue(null);
      const preview = await previewTeams('event-1');
      expect(preview.players.map((p) => p.eventPlayerId)).toEqual(['event-player-1', 'event-player-3']);

      event.players[1].payment_type = null;
      event.qualification_round_enabled = true;
      (eventDb.getQualificationRound as jest.Mock).mockResolvedValue({ frame_count: 5 });
      (eventDb.getQualificationFrameCounts as jest.Mock).mockResolvedValue({ 'event-player-1': 5, 'event-player-3': 5 });
      await expect(validateEventStatusTransition('event-1', 'bracket', event, pg as never)).resolves.toBeUndefined();
    });

    it('previews only paid players', async () => {
      (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue(eventWithPayments('cash', null, 'cash'));
      (eventDb.getReopenedTeamDraft as jest.Mock).mockResolvedValue(null);
      const preview = await previewTeams('event-1');
      expect(preview.players.map((p) => p.eventPlayerId)).toEqual(['event-player-1', 'event-player-3']);
    });

    describe('when the paid players cannot be split evenly', () => {
      const setUp = (assignment: 'random_pairing' | 'random_flat', kept: unknown, ...payments: Array<'cash' | null>) => {
        (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue({ ...eventWithPayments(...payments), team_assignment: assignment });
        (eventDb.getReopenedTeamDraft as jest.Mock).mockResolvedValue(kept);
      };
      const keptPair = (pools: [string | null, string | null]) => [{ seed: 1, members: [
        { event_player_id: 'event-player-1', slot: 1, pool: pools[0] },
        { event_player_id: 'event-player-2', slot: 2, pool: pools[1] },
      ] }];

      it.each([
        ['a Pool A/B draw', 'random_pairing', null],
        ['a flat draw', 'random_flat', null],
        ['kept Pool A/B teams', 'random_pairing', keptPair(['A', 'B'])],
        ['kept flat teams', 'random_flat', keptPair([null, null])],
      ] as const)('names the unpaid players for %s', async (_name, assignment, kept) => {
        setUp(assignment, kept, 'cash', 'cash', 'cash', null);
        await expect(previewTeams('event-1')).rejects.toMatchObject({
          name: 'BadRequestError',
          message: expect.stringMatching(/^1 registered player isn't marked paid, and the 3 paid /),
        });
      });

      it.each([
        ['random_pairing', /^Pool A has \d paid players? and Pool B has \d\./],
        ['random_flat', /^3 players can't be split into teams of 2/],
      ] as const)('keeps the %s message when everyone is paid', async (assignment, message) => {
        setUp(assignment, null, 'cash', 'cash', 'cash');
        await expect(previewTeams('event-1')).rejects.toThrow(message);
      });
    });

    it('rejects the preview when nobody has paid', async () => {
      (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue(eventWithPayments(null, null));
      await expect(previewTeams('event-1')).rejects.toThrow('No players have been marked as paid yet');
    });
  });

  it('hides access code and payment type from a public viewer', async () => {
    (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue(createMockEventWithDetails({ id: 'event-1' }));
    await expect(getEventForViewer('event-1')).resolves.toMatchObject({ access_code: null, viewer_is_admin: false, kept_teams: null });
    expect(eventDb.getEventAccessCode).not.toHaveBeenCalled();
    expect(eventDb.getReopenedTeamDraft).not.toHaveBeenCalled();
    expect(eventDb.getEventWithPlayers).toHaveBeenCalledWith(pg, 'event-1', { includePaymentType: false });
  });

  it('authorizes league event lists before querying', async () => {
    (eventDb.getEventsByLeagueId as jest.Mock).mockResolvedValue([]);
    await expect(getEventsByLeagueId('league-1')).resolves.toEqual([]);
    expect(authorizeLeagueAdmin).toHaveBeenCalledWith('league-1');
    expect(eventDb.getEventsByLeagueId).toHaveBeenCalledWith(pg, 'league-1');
  });

  it('adds bracket progress to live events and lent lanes to running second chances', async () => {
    (eventDb.getEventsByLeagueId as jest.Mock).mockResolvedValue([
      { id: 'main', status: 'bracket', link_type: null, parent_event_id: null },
      { id: 'sc', status: 'pre-bracket', link_type: 'second_chance', parent_event_id: 'main' },
      { id: 'old', status: 'completed', link_type: null, parent_event_id: null },
      { id: 'old-sc', status: 'completed', link_type: 'second_chance', parent_event_id: 'old' },
    ]);
    (bracketDb.getBracketProgressRows as jest.Mock).mockResolvedValue(new Map([['main', {
      groups: [{ id: 1, number: 1 }],
      rounds: [{ id: 1, group_id: 1, number: 1 }],
      matches: [
        { round_id: 1, status: 4, opponent1: { id: 1 }, opponent2: { id: 2 } },
        { round_id: 1, status: 2, opponent1: { id: 3 }, opponent2: { id: 4 } },
        { round_id: 1, status: 0, opponent1: { id: 5 }, opponent2: null },
      ],
    }]]));
    (laneDb.getBorrowedLaneLabels as jest.Mock).mockResolvedValue(new Map([['sc', ['Lane 3', 'Lane 4']]]));

    const events = await getEventsByLeagueId('league-1');

    expect(bracketDb.getBracketProgressRows).toHaveBeenCalledWith(pg, ['main']);
    expect(laneDb.getBorrowedLaneLabels).toHaveBeenCalledWith(pg, ['sc']);
    expect(events.map((event) => [event.id, event.match_progress, event.borrowed_lane_labels])).toEqual([
      ['main', { played: 1, total: 2 }, []],
      ['sc', null, ['Lane 3', 'Lane 4']],
      ['old', null, []],
      ['old-sc', null, []],
    ]);
  });

  it('does not query a league event list when authorization fails', async () => {
    (authorizeLeagueAdmin as jest.Mock).mockRejectedValue(new ForbiddenError('Insufficient permissions'));
    await expect(getEventsByLeagueId('league-1')).rejects.toThrow(ForbiddenError);
    expect(eventDb.getEventsByLeagueId).not.toHaveBeenCalled();
  });

  describe('createEvent', () => {
    const data = {
      league_id: 'league-1', event_date: '2026-10-09', location: 'Test', lane_count: 4,
      putt_distance_ft: 25, access_code: '  Code12  ', qualification_round_enabled: false,
      bracket_frame_count: 5, qualification_frame_count: 5,
    };

    beforeEach(() => {
      (eventDb.isAccessCodeUnique as jest.Mock).mockResolvedValue(true);
      (eventDb.createEvent as jest.Mock).mockResolvedValue(createMockEvent({ id: 'new-event' }));
    });

    it('creates and copies players through the same transaction executor', async () => {
      (eventDb.getEventLeagueId as jest.Mock).mockResolvedValue('league-1');
      await createEvent({ ...data, copy_players_from_event_id: 'source-event' });
      expect(eventDb.isAccessCodeUnique).toHaveBeenCalledWith(pg, 'code12');
      expect(eventDb.createEvent).toHaveBeenCalledWith(pg, expect.objectContaining({
        access_code: 'code12', entry_fee_per_player: null, admin_fees: null, admin_fee_per_player: null,
      }));
      expect(eventDb.copyEventPlayers).toHaveBeenCalledWith(pg, 'source-event', 'new-event', 15);
    });

    it('rejects a source event from another league before inserting', async () => {
      (eventDb.getEventLeagueId as jest.Mock).mockResolvedValue('other-league');
      await expect(createEvent({ ...data, copy_players_from_event_id: 'source-event' }))
        .rejects.toThrow('Source event must belong to the same league');
      expect(eventDb.createEvent).not.toHaveBeenCalled();
    });

    it('rejects duplicate and short access codes', async () => {
      (eventDb.isAccessCodeUnique as jest.Mock).mockResolvedValue(false);
      await expect(createEvent(data)).rejects.toThrow(BadRequestError);
      await expect(createEvent({ ...data, access_code: 'short' })).rejects.toThrow(BadRequestError);
    });

    it('stores the team format and rejects random pairing above doubles', async () => {
      await createEvent({ ...data, team_size: 3, team_assignment: 'random_flat' });
      expect(eventDb.createEvent).toHaveBeenCalledWith(pg, expect.objectContaining({
        team_size: 3, team_assignment: 'random_flat',
      }));
      await expect(createEvent({ ...data, team_size: 3, team_assignment: 'random_pairing' }))
        .rejects.toThrow(/use a flat random draw/);
    });

    describe('handicap choice', () => {
      const zones = [{ zone: 1, distance_ft: 21 }];
      const handicapLeague = () => {
        (handicapDb.getLeagueHandicapSettings as jest.Mock).mockResolvedValue({ settings: { enabled: true } });
        (handicapDb.getLeagueZones as jest.Mock).mockResolvedValue(zones);
      };

      it('follows the league when omitted, reading it under the league handicap lock', async () => {
        handicapLeague();
        await createEvent(data);
        expect(lockLeagueHandicap).toHaveBeenCalledWith(pg, 'league-1');
        expect(eventDb.createEvent).toHaveBeenCalledWith(pg, expect.objectContaining({ handicap_enabled: true }));
        expect(handicapDb.replaceEventZoneDistances).toHaveBeenCalledWith(pg, 'new-event', zones);
      });

      it('makes a one-distance event in a handicap league when asked', async () => {
        handicapLeague();
        await createEvent({ ...data, handicap_enabled: false });
        expect(eventDb.createEvent).toHaveBeenCalledWith(pg, expect.objectContaining({ handicap_enabled: false, putt_distance_ft: 25 }));
        expect(handicapDb.replaceEventZoneDistances).not.toHaveBeenCalled();
      });

      it('refuses handicaps in a league that does not use them', async () => {
        (handicapDb.getLeagueHandicapSettings as jest.Mock).mockResolvedValue(null);
        await expect(createEvent({ ...data, handicap_enabled: true })).rejects.toThrow('This league does not use distance handicaps');
        expect(eventDb.createEvent).not.toHaveBeenCalled();
      });
    });
  });

  describe('updateEventSettings team format', () => {
    const config = { status: 'pre-bracket', team_size: 2, team_assignment: 'random_pairing', double_grand_final: true, bracket_format: 'double_elimination', third_place_match: false };

    beforeEach(() => {
      (eventDb.getEventWithPlayers as jest.Mock).mockResolvedValue(createMockEventWithDetails({ status: 'pre-bracket' }));
      (eventDb.getEventById as jest.Mock).mockResolvedValue(createMockEvent());
    });

    it('changes the format before bracket play', async () => {
      (eventDb.getEventBracketConfig as jest.Mock).mockResolvedValue(config);
      await updateEventSettings('event-1', { team_size: 1 });
      expect(eventDb.updateEventSettings).toHaveBeenCalledWith(pg, 'event-1', { team_size: 1 });
    });

    it('validates the merged format', async () => {
      (eventDb.getEventBracketConfig as jest.Mock).mockResolvedValue({ ...config, team_size: 3, team_assignment: 'manual' });
      await expect(updateEventSettings('event-1', { team_assignment: 'random_pairing' }))
        .rejects.toThrow(/use a flat random draw/);
      expect(eventDb.updateEventSettings).not.toHaveBeenCalled();
    });

    it('refuses to change the format once teams exist', async () => {
      (eventDb.getEventBracketConfig as jest.Mock).mockResolvedValue({ ...config, status: 'bracket' });
      await expect(updateEventSettings('event-1', { team_assignment: 'manual' }))
        .rejects.toThrow('Team format can only be changed before bracket play starts');
    });
  });

  it('uses the authorized pg client for delete and update', async () => {
    const updated = createMockEvent({ id: 'event-1', location: 'New' });
    (eventDb.updateEvent as jest.Mock).mockResolvedValue(updated);
    await deleteEvent('event-1');
    await expect(updateEvent('event-1', { location: 'New' })).resolves.toBe(updated);
    expect(eventDb.deleteEvent).toHaveBeenCalledWith(pg, 'event-1');
    expect(eventDb.updateEvent).toHaveBeenCalledWith(pg, 'event-1', { location: 'New' });
  });

  it('runs qualification completion reads through the supplied admin pg', async () => {
    const players = createMockEventPlayers(2, 'event-1');
    players.forEach((player) => { player.payment_type = 'cash'; });
    const event = createMockEventWithDetails({ status: 'pre-bracket', qualification_round_enabled: true }, players);
    (eventDb.getQualificationRound as jest.Mock).mockResolvedValue({ frame_count: 5 });
    (eventDb.getQualificationFrameCounts as jest.Mock).mockResolvedValue({
      [players[0].id]: 5, [players[1].id]: 5,
    });
    await expect(validateEventStatusTransition('event-1', 'bracket', event, pg as never)).resolves.toBeUndefined();
    expect(eventDb.getQualificationRound).toHaveBeenCalledWith(pg, 'event-1');
    expect(eventDb.getQualificationFrameCounts).toHaveBeenCalledWith(pg, 'event-1');
  });

  describe('pre-bracket to bracket player count', () => {
    function paidEvent(playerCount: number, teamSize: number) {
      const players = createMockEventPlayers(playerCount, 'event-1');
      players.forEach((player) => { player.payment_type = 'cash'; });
      return createMockEventWithDetails({ status: 'pre-bracket', team_size: teamSize }, players);
    }

    it('treats waived players as paid', async () => {
      const event = paidEvent(4, 2);
      event.players[0].payment_type = 'waived';
      await expect(validateEventStatusTransition('event-1', 'bracket', event, pg as never)).resolves.toBeUndefined();
      event.players[1].payment_type = null;
      await expect(validateEventStatusTransition('event-1', 'bracket', event, pg as never))
        .rejects.toThrow('All players must be marked as paid before starting bracket play');
    });

    it.each([
      [1, 1], [1, 5], [2, 4], [2, 8], [3, 6], [3, 9],
    ])('allows team size %i with %i players', async (teamSize, playerCount) => {
      await expect(
        validateEventStatusTransition('event-1', 'bracket', paidEvent(playerCount, teamSize), pg as never)
      ).resolves.toBeUndefined();
    });

    it.each([
      [2, 5, "5 players can't be split into teams of 2: add 1 player or remove 1 player before starting bracket play"],
      [3, 16, "16 players can't be split into teams of 3: add 2 players or remove 1 player before starting bracket play"],
      [3, 4, "4 players can't be split into teams of 3: add 2 players or remove 1 player before starting bracket play"],
    ])('blocks team size %i with %i players, naming the shortfall', async (teamSize, playerCount, message) => {
      await expect(
        validateEventStatusTransition('event-1', 'bracket', paidEvent(playerCount, teamSize), pg as never)
      ).rejects.toThrow(new BadRequestError(message));
    });
  });
});

describe('deleteEvent with linked events', () => {
  const pg = { kind: 'pg' };

  beforeEach(() => {
    jest.clearAllMocks();
    (authorizeEventAdmin as jest.Mock).mockResolvedValue({ user: createMockUser(), pg });
  });

  it('refuses while a linked event has moved past created, deleting nothing', async () => {
    const children = [{ id: 'child-1', status: 'pre-bracket' }];
    (eventDb.getChildEvents as jest.Mock).mockResolvedValueOnce(children).mockResolvedValueOnce(children);
    await expect(deleteEvent('event-1')).rejects.toThrow(ConflictError);
    expect(eventDb.deleteEvent).not.toHaveBeenCalled();
  });

  it('locks the event and its linked events together, then deletes created children before the parent', async () => {
    const children = [{ id: 'child-1', status: 'created' }];
    (eventDb.getChildEvents as jest.Mock).mockResolvedValueOnce(children).mockResolvedValueOnce(children);
    await deleteEvent('event-1');
    expect(lockEvents).toHaveBeenCalledWith(pg, ['event-1', 'child-1']);
    expect(eventDb.lockEventRows).toHaveBeenCalledWith(pg, ['event-1', 'child-1']);
    expect(eventDb.lockEventMatchesAndLanes).toHaveBeenCalledWith(pg, ['event-1', 'child-1']);
    expect(saveDeletionCopy).toHaveBeenCalledWith(pg, expect.objectContaining({ eventIds: ['child-1', 'event-1'] }));
    expect((eventDb.deleteEvent as jest.Mock).mock.calls).toEqual([[pg, 'child-1'], [pg, 'event-1']]);
    // Lanes lent to the child go back before it is deleted.
    expect(returnAllLanesTx).toHaveBeenCalledWith(pg, 'event-1', 'child-1');
  });

  it('refuses when a linked event appeared before the locks were taken', async () => {
    (eventDb.getChildEvents as jest.Mock)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'child-1', status: 'created' }]);
    await expect(deleteEvent('event-1')).rejects.toThrow(ConflictError);
    expect(eventDb.deleteEvent).not.toHaveBeenCalled();
  });
});
