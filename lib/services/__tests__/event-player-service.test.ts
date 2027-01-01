/**
 * Event Player Service Tests
 *
 * Tests for event player management functions:
 * - addPlayerToEvent()
 * - createPlayerInEvent()
 * - removePlayerFromEvent()
 * - removeUnpaidPlayers()
 * - updatePlayerPayment()
 * - computePlayerScoresDb() and assignPoolsFromScores()
 */

import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '@/lib/errors';
import {
  createMockSupabaseClient,
  createMockEventWithDetails,
  createMockEventPlayer,
  createMockEventPlayers,
  MockSupabaseClient,
} from './test-utils';

// Mock dependencies
jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
}));

jest.mock('@/lib/services/auth', () => ({
  requireAuthenticatedUser: jest.fn(),
}));

jest.mock('@/lib/services/auth/require-event-admin', () => ({ requireEventAdmin: jest.fn() }));

jest.mock('@/lib/db/tx', () => ({
  withTransaction: jest.fn(async (ex, fn) => fn(ex)),
  lockEvent: jest.fn(),
}));

jest.mock('@/lib/services/handicap/snapshot', () => ({
  refreshEntrySnapshots: jest.fn(),
}));

jest.mock('@/lib/repositories/event-repository.db', () => ({
  getNewEventPlayerIds: jest.fn(),
  getEventBracketConfig: jest.fn(),
}));

jest.mock('@/lib/repositories/player-repository.db', () => ({
  insertPlayer: jest.fn(),
}));

jest.mock('@/lib/repositories/event-player-repository.db', () => ({
  getEventPlayerByPlayerAndEvent: jest.fn(),
  insertEventPlayer: jest.fn(),
  getEventPlayer: jest.fn(),
  deleteEventPlayer: jest.fn(),
  deleteUnpaidEventPlayers: jest.fn(),
  updateEventPlayerPayment: jest.fn(),
  getPfaScoresBulk: jest.fn(),
}));

jest.mock('@/lib/repositories/qualification-repository.db', () => ({ getQualificationFramesBulk: jest.fn() }));

// Import after mocking
import { getQualificationFramesBulk } from '@/lib/repositories/qualification-repository.db';
import { rankQualification } from '../event-player/ranking';
import { keptTeamPreview, validateTeamComposition } from '../event/preview';
import { computeTeamPairings } from '../team/team-service';
import { createClient } from '@/lib/supabase/server';
import { requireEventAdmin } from '@/lib/services/auth/require-event-admin';
import { refreshEntrySnapshots } from '@/lib/services/handicap/snapshot';
import * as eventPlayerRepo from '@/lib/repositories/event-player-repository.db';
import { insertPlayer } from '@/lib/repositories/player-repository.db';
import { type Executor, lockEvent, withTransaction } from '@/lib/db/tx';
import { getEventBracketConfig, getNewEventPlayerIds } from '@/lib/repositories/event-repository.db';
import {
  addPlayerToEvent,
  createPlayerInEvent,
  removePlayerFromEvent,
  removeUnpaidPlayers,
  updatePlayerPayment,
  assignPoolsFromScores,
  computePlayerScoresDb,
  PFA_LOOKBACK_MONTHS,
  getPfaSinceDate,
} from '../event-player/event-player-service';

describe('qualification rankings', () => {
  const poolDraw = { teamSize: 2, teamAssignment: 'random_pairing' } as const;
  const flatDraw = { teamSize: 2, teamAssignment: 'random_flat' } as const;

  it('uses countback at the pool cut, including missing frames as zero, independent of input order', () => {
    const players = createMockEventPlayers(4);
    const [first, second, third, last] = players;
    const frames = {
      [first.id]: [{ frame_number: 1, points_earned: 4 }],
      [second.id]: [{ frame_number: 3, points_earned: 1 }, { frame_number: 2, points_earned: 2 }],
      [third.id]: [{ frame_number: 1, points_earned: 2 }, { frame_number: 3, points_earned: 1 }],
    };
    for (const roster of [players, [...players].reverse()]) {
      const { scores } = rankQualification(roster, frames, poolDraw);
      expect(assignPoolsFromScores(scores.reverse()).map((p) => [p.eventPlayerId, p.pool])).toEqual([
        [first.id, 'A'], [second.id, 'A'], [third.id, 'B'], [last.id, 'B'],
      ]);
    }
  });

  it('uses Default Pool only for pools, then earlier registration and entry id', () => {
    const [a, b, c] = createMockEventPlayers(3);
    b.created_at = '2023-10-20T12:00:00Z';
    expect(rankQualification([c, b, a], {}, poolDraw).scores.map((p) => p.eventPlayerId)).toEqual([a.id, c.id, b.id]);
    expect(rankQualification([c, b, a], {}, flatDraw).scores.map((p) => p.eventPlayerId)).toEqual([b.id, a.id, c.id]);
  });

  it('distinguishes missing and recorded zeros while ignoring input order and non-pool preferences', () => {
    const [a, b] = createMockEventPlayers(2);
    const frames = { [a.id]: [{ frame_number: 2, points_earned: 0 }] };
    const { qualificationRevision } = rankQualification([a, b], frames, flatDraw);
    expect(rankQualification([a, b], {}, flatDraw).qualificationRevision).not.toBe(qualificationRevision);
    a.player.default_pool = 'B';
    expect(rankQualification([b, a], frames, flatDraw).qualificationRevision).toBe(qualificationRevision);
  });

  it.each([
    { teamSize: 2, teamAssignment: 'random_pairing' },
    { teamSize: 1, teamAssignment: 'random_pairing' },
    { teamSize: 2, teamAssignment: 'random_flat' },
  ] as const)('seeds tied $teamAssignment teams of $teamSize identically at preview and start', (format) => {
    const pooled = format.teamSize === 2 && format.teamAssignment === 'random_pairing';
    const { scores: players } = rankQualification(createMockEventPlayers(4), {}, format);
    const entrants = pooled ? assignPoolsFromScores(players) : players;
    const preview = computeTeamPairings(format, [...entrants].reverse(), (max) => max - 1);
    expect(preview[0].members.map((m) => m.eventPlayerId)).toContain(players[0].eventPlayerId);
    expect(validateTeamComposition({ players, teams: [...preview].reverse(), teamSize: format.teamSize })).toEqual(preview);
  });

  it('ranks newcomers and breaks tied kept and hand-built teams by the best member in either slot', () => {
    const { scores: players } = rankQualification(createMockEventPlayers(4), {}, poolDraw);
    const [first, second, third, fourth] = players.map((p) => p.eventPlayerId);
    const kept = [{ members: [
      { event_player_id: second, slot: 1, pool: 'A' as const },
      { event_player_id: third, slot: 2, pool: 'B' as const },
    ] }];
    const preview = keptTeamPreview({ scores: [...players].reverse(), kept, teamSize: 2, pooled: true });
    expect(preview.newTeamSeeds).toEqual([1]);
    expect(preview.teamPairings[0].members.map((m) => m.eventPlayerId)).toEqual([first, fourth]);
    const manual = [preview.teamPairings[1], { members: [
      { eventPlayerId: fourth, slot: 1 }, { eventPlayerId: first, slot: 2 },
    ] }];
    const teams = validateTeamComposition({ players, teams: manual, teamSize: 2 });
    expect(teams[0].members[1].eventPlayerId).toBe(first);
  });
});

describe('Event Player Service', () => {
  let mockSupabase: MockSupabaseClient;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSupabase = createMockSupabaseClient();
    (createClient as jest.Mock).mockResolvedValue(mockSupabase);
    (requireEventAdmin as jest.Mock).mockResolvedValue({ pg: mockSupabase });
  });

  describe('addPlayerToEvent', () => {
    const eventId = 'event-123';
    const playerId = 'player-123';

    it('should add player to event successfully', async () => {
      const event = createMockEventWithDetails({ id: eventId, status: 'pre-bracket' });
      (getEventBracketConfig as jest.Mock).mockResolvedValue(event);

      (eventPlayerRepo.getEventPlayerByPlayerAndEvent as jest.Mock).mockResolvedValue(null);
      (eventPlayerRepo.insertEventPlayer as jest.Mock).mockResolvedValue('ep-123');

      const mockEventPlayer = createMockEventPlayer({
        id: 'ep-123',
        event_id: eventId,
        player_id: playerId,
      });
      (eventPlayerRepo.getEventPlayer as jest.Mock).mockResolvedValue(mockEventPlayer);
      (getNewEventPlayerIds as jest.Mock).mockResolvedValue(['ep-123']);

      const result = await addPlayerToEvent(eventId, playerId);

      expect(result).toEqual({ ...mockEventPlayer, is_new: true });
      expect(getNewEventPlayerIds).toHaveBeenCalledWith(mockSupabase, eventId, ['ep-123']);
      expect(eventPlayerRepo.insertEventPlayer).toHaveBeenCalledWith(
        mockSupabase,
        eventId,
        playerId,
        event.putt_distance_ft
      );
      expect(refreshEntrySnapshots).toHaveBeenCalledWith(mockSupabase, eventId, { entryIds: ['ep-123'] });
    });

    it('should throw BadRequestError when event is not in pre-bracket status', async () => {
      const event = createMockEventWithDetails({ id: eventId, status: 'bracket' });
      (getEventBracketConfig as jest.Mock).mockResolvedValue(event);

      await expect(addPlayerToEvent(eventId, playerId)).rejects.toThrow(BadRequestError);
      await expect(addPlayerToEvent(eventId, playerId)).rejects.toThrow(
        'Players can only be added to events in pre-bracket status'
      );
      expect(eventPlayerRepo.insertEventPlayer).not.toHaveBeenCalled();
    });

    it('should throw BadRequestError when player is already in event', async () => {
      const event = createMockEventWithDetails({ id: eventId, status: 'pre-bracket' });
      (getEventBracketConfig as jest.Mock).mockResolvedValue(event);

      const existingPlayer = createMockEventPlayer({
        event_id: eventId,
        player_id: playerId,
      });
      (eventPlayerRepo.getEventPlayerByPlayerAndEvent as jest.Mock).mockResolvedValue(
        existingPlayer
      );

      await expect(addPlayerToEvent(eventId, playerId)).rejects.toThrow(BadRequestError);
      await expect(addPlayerToEvent(eventId, playerId)).rejects.toThrow(
        'Player is already in this event'
      );
    });
  });

  describe('createPlayerInEvent', () => {
    const eventId = 'event-123';
    const input = { name: 'Sam Chains', email: 'sam@example.com', nickname: 'Sam' };

    it('creates the player and their entry in one transaction', async () => {
      const event = createMockEventWithDetails({ id: eventId, status: 'pre-bracket' });
      (getEventBracketConfig as jest.Mock).mockResolvedValue(event);
      const tx = { name: 'tx' };
      (withTransaction as jest.Mock).mockImplementationOnce(async (_ex, fn) => fn(tx));
      (insertPlayer as jest.Mock).mockResolvedValue({ id: 'new-player' });
      (eventPlayerRepo.insertEventPlayer as jest.Mock).mockResolvedValue('ep-1');
      const entry = createMockEventPlayer({ id: 'ep-1', event_id: eventId, player_id: 'new-player' });
      (eventPlayerRepo.getEventPlayer as jest.Mock).mockResolvedValue(entry);
      (getNewEventPlayerIds as jest.Mock).mockResolvedValue(['ep-1']);

      await expect(createPlayerInEvent(eventId, { ...input, defaultPool: 'A' })).resolves.toEqual({ ...entry, is_new: true });

      expect(withTransaction).toHaveBeenCalledTimes(1);
      expect(insertPlayer).toHaveBeenCalledWith(tx, {
        full_name: 'Sam Chains',
        email: 'sam@example.com',
        nickname: 'Sam',
        setting: { league_id: event.league_id, default_pool: 'A' },
      });
      expect(eventPlayerRepo.insertEventPlayer).toHaveBeenCalledWith(tx, eventId, 'new-player', event.putt_distance_ft);
      expect(refreshEntrySnapshots).toHaveBeenCalledWith(tx, eventId, { entryIds: ['ep-1'] });
    });

    it('saves no league setting without a default pool', async () => {
      (getEventBracketConfig as jest.Mock).mockResolvedValue(createMockEventWithDetails({ id: eventId, status: 'pre-bracket' }));
      (insertPlayer as jest.Mock).mockResolvedValue({ id: 'new-player' });
      (getNewEventPlayerIds as jest.Mock).mockResolvedValue([]);

      await createPlayerInEvent(eventId, input);

      expect(insertPlayer).toHaveBeenCalledWith(mockSupabase, expect.objectContaining({ setting: undefined }));
    });

    it('writes nothing when the caller is not an event admin', async () => {
      (requireEventAdmin as jest.Mock).mockRejectedValue(new ForbiddenError('Insufficient permissions'));

      await expect(createPlayerInEvent(eventId, input)).rejects.toThrow(ForbiddenError);
      expect(withTransaction).not.toHaveBeenCalled();
      expect(insertPlayer).not.toHaveBeenCalled();
    });

    it('writes nothing once the event has left pre-bracket', async () => {
      (getEventBracketConfig as jest.Mock).mockResolvedValue(createMockEventWithDetails({ id: eventId, status: 'bracket' }));

      await expect(createPlayerInEvent(eventId, input)).rejects.toThrow(
        'Players can only be added to events in pre-bracket status'
      );
      expect(insertPlayer).not.toHaveBeenCalled();
    });
  });

  describe('removePlayerFromEvent', () => {
    const eventId = 'event-123';
    const eventPlayerId = 'ep-123';

    it('should remove player from event successfully', async () => {
      const event = createMockEventWithDetails({ id: eventId, status: 'pre-bracket' });
      (getEventBracketConfig as jest.Mock).mockResolvedValue(event);
      (eventPlayerRepo.deleteEventPlayer as jest.Mock).mockResolvedValue(undefined);

      const result = await removePlayerFromEvent(eventId, eventPlayerId);

      expect(result).toEqual({ success: true });
      expect(eventPlayerRepo.deleteEventPlayer).toHaveBeenCalledWith(
        mockSupabase,
        eventId,
        eventPlayerId
      );
    });

    it('should throw BadRequestError when eventPlayerId is empty', async () => {
      await expect(removePlayerFromEvent(eventId, '')).rejects.toThrow(BadRequestError);
      await expect(removePlayerFromEvent(eventId, '')).rejects.toThrow(
        'Event Player ID is required'
      );
    });

    it('should throw BadRequestError when event is not in pre-bracket status', async () => {
      const event = createMockEventWithDetails({ id: eventId, status: 'bracket' });
      (getEventBracketConfig as jest.Mock).mockResolvedValue(event);

      await expect(removePlayerFromEvent(eventId, eventPlayerId)).rejects.toThrow(
        BadRequestError
      );
      await expect(removePlayerFromEvent(eventId, eventPlayerId)).rejects.toThrow(
        'Players can only be removed from events in pre-bracket status'
      );
      expect(eventPlayerRepo.deleteEventPlayer).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['addPlayerToEvent', () => addPlayerToEvent('event-123', 'player-123')],
    ['createPlayerInEvent', () => createPlayerInEvent('event-123', { name: 'Sam', email: 'sam@example.com' })],
    ['removePlayerFromEvent', () => removePlayerFromEvent('event-123', 'ep-123')],
  ])('%s checks the status on the event row locked after the event lock', async (_name, change) => {
    const calls: string[] = [];
    jest.mocked(lockEvent).mockImplementationOnce(async () => { calls.push('event lock'); });
    jest.mocked(getEventBracketConfig).mockImplementationOnce(async (_tx, _id, opts) => {
      calls.push(`event row ${opts?.lock}`);
      return null;
    });
    await expect(change()).rejects.toThrow('Event not found');
    expect(calls).toEqual(['event lock', 'event row update']);
  });

  describe('removeUnpaidPlayers', () => {
    const calls: string[] = [];
    beforeEach(() => {
      calls.length = 0;
      jest.mocked(lockEvent).mockImplementation(async () => { calls.push('event lock'); });
      jest.mocked(getEventBracketConfig).mockImplementation(async (_tx, _id, opts) => {
        calls.push(`event row ${opts?.lock}`);
        return { status: 'pre-bracket' } as never;
      });
      jest.mocked(eventPlayerRepo.deleteUnpaidEventPlayers).mockImplementation(async () => {
        calls.push('delete');
        return ['ep-1'];
      });
    });

    it('deletes under the event locks and returns the ids that were removed', async () => {
      expect(await removeUnpaidPlayers('event-123', ['ep-1', 'ep-2'])).toEqual(['ep-1']);
      expect(withTransaction).toHaveBeenCalledTimes(1);
      expect(calls).toEqual(['event lock', 'event row update', 'delete']);
      expect(eventPlayerRepo.deleteUnpaidEventPlayers).toHaveBeenCalledWith(mockSupabase, 'event-123', ['ep-1', 'ep-2']);
    });

    it.each([
      ['has started its bracket', { status: 'bracket' }, 'The bracket has already started, so players can’t be removed anymore'],
      ['is not open yet', { status: 'created' }, 'Registration isn’t open for this event yet'],
      ['is gone', null, 'Event not found'],
    ])('removes nobody when the locked event %s', async (_case, locked, message) => {
      jest.mocked(getEventBracketConfig).mockResolvedValue(locked as never);
      await expect(removeUnpaidPlayers('event-123', ['ep-1'])).rejects.toThrow(message);
      expect(eventPlayerRepo.deleteUnpaidEventPlayers).not.toHaveBeenCalled();
    });

    it('requires an event admin', async () => {
      (requireEventAdmin as jest.Mock).mockRejectedValue(new ForbiddenError('Insufficient permissions'));
      await expect(removeUnpaidPlayers('event-123', ['ep-1'])).rejects.toThrow(ForbiddenError);
      expect(withTransaction).not.toHaveBeenCalled();
    });
  });

  describe('updatePlayerPayment', () => {
    const eventId = 'event-123';
    const playerId = 'player-123';

    it('should update payment status successfully', async () => {
      const updatedPlayer = createMockEventPlayer({
        event_id: eventId,
        player_id: playerId,
        payment_type: 'cash',
      });
      (eventPlayerRepo.updateEventPlayerPayment as jest.Mock).mockResolvedValue(
        updatedPlayer
      );

      const result = await updatePlayerPayment(eventId, playerId, 'cash');

      expect(result).toEqual(updatedPlayer);
      expect(eventPlayerRepo.updateEventPlayerPayment).toHaveBeenCalledWith(
        mockSupabase,
        eventId,
        playerId,
        'cash'
      );
    });

    it('should throw NotFoundError when player not found in event', async () => {
      (eventPlayerRepo.updateEventPlayerPayment as jest.Mock).mockResolvedValue(null);

      await expect(updatePlayerPayment(eventId, playerId, 'cash')).rejects.toThrow(
        NotFoundError
      );
      await expect(updatePlayerPayment(eventId, playerId, 'cash')).rejects.toThrow(
        'Player not found in this event'
      );
    });

    it('should handle setting payment to null', async () => {
      const updatedPlayer = createMockEventPlayer({
        event_id: eventId,
        player_id: playerId,
        payment_type: null,
      });
      (eventPlayerRepo.updateEventPlayerPayment as jest.Mock).mockResolvedValue(
        updatedPlayer
      );

      const result = await updatePlayerPayment(eventId, playerId, null);

      expect(result.payment_type).toBeNull();
      expect(eventPlayerRepo.updateEventPlayerPayment).toHaveBeenCalledWith(
        mockSupabase,
        eventId,
        playerId,
        null
      );
    });
  });

  describe('PFA lookback', () => {
    it('should use 18 months as the lookback window', () => {
      expect(PFA_LOOKBACK_MONTHS).toBe(18);
    });

    it('getPfaSinceDate should return a date ~18 months ago', () => {
      const now = new Date();
      const since = getPfaSinceDate();
      const diffMs = now.getTime() - since.getTime();
      const diffMonths = diffMs / (1000 * 60 * 60 * 24 * 30);
      expect(diffMonths).toBeGreaterThan(17);
      expect(diffMonths).toBeLessThan(19);
    });
  });

  describe('pool assignments', () => {
    const pg = {} as Executor;
    const eventId = 'event-123';

    it('should compute pool assignments without persisting', async () => {
      const players = createMockEventPlayers(4, eventId);
      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: false },
        players
      );

      (eventPlayerRepo.getPfaScoresBulk as jest.Mock).mockResolvedValue(new Map());

      const result = assignPoolsFromScores((await computePlayerScoresDb(pg, eventId, event)).scores);

      expect(result).toHaveLength(4);
      expect(result.filter((pa) => pa.pool === 'A')).toHaveLength(2);
      expect(result.filter((pa) => pa.pool === 'B')).toHaveLength(2);
    });

    it('should use 18-month PFA lookback window', async () => {
      const players = createMockEventPlayers(2, eventId);
      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: false },
        players
      );

      (eventPlayerRepo.getPfaScoresBulk as jest.Mock).mockResolvedValue(new Map());

      assignPoolsFromScores((await computePlayerScoresDb(pg, eventId, event)).scores);

      expect(eventPlayerRepo.getPfaScoresBulk).toHaveBeenCalledWith(
        pg, players.map(p => p.player_id), expect.any(Date),
        { leagueId: event.league_id, puttDistanceFt: event.putt_distance_ft }
      );
      const sinceArg = (eventPlayerRepo.getPfaScoresBulk as jest.Mock).mock.calls[0][2] as Date;
      const now = new Date();
      const diffMs = now.getTime() - sinceArg.getTime();
      const diffMonths = diffMs / (1000 * 60 * 60 * 24 * 30);
      expect(diffMonths).toBeGreaterThan(17);
      expect(diffMonths).toBeLessThan(19);
    });

    it('should throw BadRequestError when no players', async () => {
      const event = createMockEventWithDetails({ id: eventId }, []);

      await expect(computePlayerScoresDb(pg, eventId, event)).rejects.toThrow(
        BadRequestError
      );
      await expect(computePlayerScoresDb(pg, eventId, event)).rejects.toThrow(
        'No players registered for this event'
      );
    });

    it('should throw BadRequestError when pools already assigned', async () => {
      const players = createMockEventPlayers(4, eventId);
      players[0].pool = 'A';
      const event = createMockEventWithDetails({ id: eventId }, players);

      await expect(computePlayerScoresDb(pg, eventId, event)).rejects.toThrow(
        BadRequestError
      );
      await expect(computePlayerScoresDb(pg, eventId, event)).rejects.toThrow(
        'Players have already been assigned to pools'
      );
    });

    it('should sort players by score with tie-breaking', async () => {
      const players = createMockEventPlayers(4, eventId);
      // Set different default pools for tie-breaking
      players[0].player.default_pool = 'A';
      players[1].player.default_pool = 'B';
      players[2].player.default_pool = 'A';
      players[3].player.default_pool = 'B';

      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: true },
        players
      );

      // All same scores to test tie-breaking
      (getQualificationFramesBulk as jest.Mock).mockResolvedValue(
        Object.fromEntries(players.map((p) => [p.id, [{ frame_number: 1, points_earned: 2 }]]))
      );

      const result = assignPoolsFromScores((await computePlayerScoresDb(pg, eventId, event)).scores);

      // Players with default_pool 'A' should rank higher in ties
      expect(result.map((p) => p.eventPlayerId)).toEqual([players[0].id, players[2].id, players[1].id, players[3].id]);
      expect(getQualificationFramesBulk).toHaveBeenCalledTimes(1);
    });

    it('reads every qualification total in one query and scores players without frames as 0', async () => {
      const players = createMockEventPlayers(3, eventId);
      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: true },
        players
      );
      (getQualificationFramesBulk as jest.Mock).mockResolvedValue({
        [players[0].id]: [{ frame_number: 1, points_earned: 1 }],
        [players[2].id]: [{ frame_number: 1, points_earned: 4 }, { frame_number: 2, points_earned: 2 }],
      });

      const { scores } = await computePlayerScoresDb(pg, eventId, event);

      expect(getQualificationFramesBulk).toHaveBeenCalledTimes(1);
      expect(scores.map((s) => s.eventPlayerId)).toEqual([players[2].id, players[0].id, players[1].id]);
      expect(scores.map((s) => s.pfaScore)).toEqual([6, 1, 0]);
      expect(scores.every((s) => s.scoringMethod === 'qualification')).toBe(true);
    });

    it('should calculate correct scoring method', async () => {
      const players = createMockEventPlayers(2, eventId);
      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: false },
        players
      );

      // Mock bulk queries - first player has PFA history, second doesn't
      const pfaScores = new Map<string, { totalPutts: number; frameCount: number }>();
      pfaScores.set(players[0].player_id, { totalPutts: 3, frameCount: 1 });
      // Second player has no PFA data
      (eventPlayerRepo.getPfaScoresBulk as jest.Mock).mockResolvedValue(pfaScores);

      const result = assignPoolsFromScores((await computePlayerScoresDb(pg, eventId, event)).scores);

      expect(result[0].scoringMethod).toBe('pfa');
      expect(result[1].scoringMethod).toBe('default');
    });

    it('should place default players directly into their defaultPool when mixed with PFA players', async () => {
      // 6 PFA players + 4 default players (2 default-A, 2 default-B) = 10 total
      const players = createMockEventPlayers(10, eventId);

      // Set default pools: first 4 are default players
      players[0].player.default_pool = 'A';
      players[1].player.default_pool = 'A';
      players[2].player.default_pool = 'B';
      players[3].player.default_pool = 'B';

      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: false },
        players
      );

      // Players 0-3: no PFA (default), Players 4-9: have PFA scores
      const pfaScores = new Map<string, { totalPutts: number; frameCount: number }>();
      pfaScores.set(players[4].player_id, { totalPutts: 50, frameCount: 20 }); // 2.5
      pfaScores.set(players[5].player_id, { totalPutts: 45, frameCount: 20 }); // 2.25
      pfaScores.set(players[6].player_id, { totalPutts: 40, frameCount: 20 }); // 2.0
      pfaScores.set(players[7].player_id, { totalPutts: 35, frameCount: 20 }); // 1.75
      pfaScores.set(players[8].player_id, { totalPutts: 30, frameCount: 20 }); // 1.5
      pfaScores.set(players[9].player_id, { totalPutts: 25, frameCount: 20 }); // 1.25
      // Players 0-3 have no PFA data (will be 'default' scoring method)

      (eventPlayerRepo.getPfaScoresBulk as jest.Mock).mockResolvedValue(pfaScores);

      const result = assignPoolsFromScores((await computePlayerScoresDb(pg, eventId, event)).scores);

      // Default-A players should be in Pool A
      const defaultAPlayers = result.filter(
        r => r.scoringMethod === 'default' && r.defaultPool === 'A'
      );
      expect(defaultAPlayers.every(p => p.pool === 'A')).toBe(true);
      expect(defaultAPlayers).toHaveLength(2);

      // Default-B players should be in Pool B
      const defaultBPlayers = result.filter(
        r => r.scoringMethod === 'default' && r.defaultPool === 'B'
      );
      expect(defaultBPlayers.every(p => p.pool === 'B')).toBe(true);
      expect(defaultBPlayers).toHaveLength(2);

      // Pool A should have 5 total (ceil(10/2)), Pool B should have 5
      expect(result.filter(r => r.pool === 'A')).toHaveLength(5);
      expect(result.filter(r => r.pool === 'B')).toHaveLength(5);

      // Top 3 scored players should be in A, bottom 3 in B
      const scoredInA = result.filter(r => r.scoringMethod === 'pfa' && r.pool === 'A');
      const scoredInB = result.filter(r => r.scoringMethod === 'pfa' && r.pool === 'B');
      expect(scoredInA).toHaveLength(3);
      expect(scoredInB).toHaveLength(3);
      // All scored-A players should have higher scores than scored-B players
      const minScoreInA = Math.min(...scoredInA.map(p => p.pfaScore));
      const maxScoreInB = Math.max(...scoredInB.map(p => p.pfaScore));
      expect(minScoreInA).toBeGreaterThan(maxScoreInB);
    });

    it('should handle all new players with direct pool placement', async () => {
      // 6 default players (3 default-A, 3 default-B), no PFA players
      const players = createMockEventPlayers(6, eventId);
      players[0].player.default_pool = 'A';
      players[1].player.default_pool = 'A';
      players[2].player.default_pool = 'A';
      players[3].player.default_pool = 'B';
      players[4].player.default_pool = 'B';
      players[5].player.default_pool = 'B';

      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: false },
        players
      );

      // No PFA data for any player
      (eventPlayerRepo.getPfaScoresBulk as jest.Mock).mockResolvedValue(new Map());

      const result = assignPoolsFromScores((await computePlayerScoresDb(pg, eventId, event)).scores);

      expect(result.filter(r => r.pool === 'A')).toHaveLength(3);
      expect(result.filter(r => r.pool === 'B')).toHaveLength(3);
      // Each player should be in their defaultPool
      result.forEach(r => {
        expect(r.pool).toBe(r.defaultPool);
      });
    });

    it('should handle imbalanced default pool preferences', async () => {
      // 4 PFA players + 4 default players (3 default-A, 1 default-B) = 8 total
      const players = createMockEventPlayers(8, eventId);

      // First 4 are default players
      players[0].player.default_pool = 'A';
      players[1].player.default_pool = 'A';
      players[2].player.default_pool = 'A';
      players[3].player.default_pool = 'B';

      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: false },
        players
      );

      const pfaScores = new Map<string, { totalPutts: number; frameCount: number }>();
      pfaScores.set(players[4].player_id, { totalPutts: 40, frameCount: 20 }); // 2.0
      pfaScores.set(players[5].player_id, { totalPutts: 30, frameCount: 20 }); // 1.5
      pfaScores.set(players[6].player_id, { totalPutts: 20, frameCount: 20 }); // 1.0
      pfaScores.set(players[7].player_id, { totalPutts: 10, frameCount: 20 }); // 0.5

      (eventPlayerRepo.getPfaScoresBulk as jest.Mock).mockResolvedValue(pfaScores);

      const result = assignPoolsFromScores((await computePlayerScoresDb(pg, eventId, event)).scores);

      // poolASize = ceil(8/2) = 4, defaultACount = 3, scoredForA = max(0, 4-3) = 1
      const defaultA = result.filter(r => r.scoringMethod === 'default' && r.defaultPool === 'A');
      const defaultB = result.filter(r => r.scoringMethod === 'default' && r.defaultPool === 'B');
      expect(defaultA.every(p => p.pool === 'A')).toBe(true);
      expect(defaultB.every(p => p.pool === 'B')).toBe(true);

      // 1 PFA player in A, 3 PFA players in B
      const pfaInA = result.filter(r => r.scoringMethod === 'pfa' && r.pool === 'A');
      const pfaInB = result.filter(r => r.scoringMethod === 'pfa' && r.pool === 'B');
      expect(pfaInA).toHaveLength(1);
      expect(pfaInB).toHaveLength(3);

      // The one PFA player in A should be the highest scored
      expect(pfaInA[0].pfaScore).toBe(2.0);
    });

    it('should behave as before when all players have PFA scores', async () => {
      // 6 PFA players, no default players — regression test
      const players = createMockEventPlayers(6, eventId);
      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: false },
        players
      );

      const pfaScores = new Map<string, { totalPutts: number; frameCount: number }>();
      pfaScores.set(players[0].player_id, { totalPutts: 60, frameCount: 20 }); // 3.0
      pfaScores.set(players[1].player_id, { totalPutts: 50, frameCount: 20 }); // 2.5
      pfaScores.set(players[2].player_id, { totalPutts: 40, frameCount: 20 }); // 2.0
      pfaScores.set(players[3].player_id, { totalPutts: 30, frameCount: 20 }); // 1.5
      pfaScores.set(players[4].player_id, { totalPutts: 20, frameCount: 20 }); // 1.0
      pfaScores.set(players[5].player_id, { totalPutts: 10, frameCount: 20 }); // 0.5

      (eventPlayerRepo.getPfaScoresBulk as jest.Mock).mockResolvedValue(pfaScores);

      const result = assignPoolsFromScores((await computePlayerScoresDb(pg, eventId, event)).scores);

      // Top 3 in Pool A, bottom 3 in Pool B
      const poolA = result.filter(r => r.pool === 'A');
      const poolB = result.filter(r => r.pool === 'B');
      expect(poolA).toHaveLength(3);
      expect(poolB).toHaveLength(3);

      // Pool A should have the highest scores
      const poolAScores = poolA.map(p => p.pfaScore).sort((a, b) => b - a);
      const poolBScores = poolB.map(p => p.pfaScore).sort((a, b) => b - a);
      expect(poolAScores).toEqual([3.0, 2.5, 2.0]);
      expect(poolBScores).toEqual([1.5, 1.0, 0.5]);
    });

    it('should handle odd number of players', async () => {
      const players = createMockEventPlayers(5, eventId);
      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: false },
        players
      );

      (eventPlayerRepo.getPfaScoresBulk as jest.Mock).mockResolvedValue(new Map());

      const result = assignPoolsFromScores((await computePlayerScoresDb(pg, eventId, event)).scores);

      // Top half (3) should be Pool A, bottom half (2) should be Pool B
      expect(result.filter((pa) => pa.pool === 'A')).toHaveLength(3);
      expect(result.filter((pa) => pa.pool === 'B')).toHaveLength(2);
    });

    it('should balance pools when all default players prefer pool B', async () => {
      // 6 default players all preferring pool B, no PFA scores
      const players = createMockEventPlayers(6, eventId);
      players.forEach(p => { p.player.default_pool = 'B'; });

      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: false },
        players
      );

      (eventPlayerRepo.getPfaScoresBulk as jest.Mock).mockResolvedValue(new Map());

      const result = assignPoolsFromScores((await computePlayerScoresDb(pg, eventId, event)).scores);

      // Both pools must have players — this is the bug fix
      expect(result.filter(r => r.pool === 'A')).toHaveLength(3);
      expect(result.filter(r => r.pool === 'B')).toHaveLength(3);
    });

    it('should balance pools when all default players prefer pool A', async () => {
      const players = createMockEventPlayers(6, eventId);
      players.forEach(p => { p.player.default_pool = 'A'; });

      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: false },
        players
      );

      (eventPlayerRepo.getPfaScoresBulk as jest.Mock).mockResolvedValue(new Map());

      const result = assignPoolsFromScores((await computePlayerScoresDb(pg, eventId, event)).scores);

      expect(result.filter(r => r.pool === 'A')).toHaveLength(3);
      expect(result.filter(r => r.pool === 'B')).toHaveLength(3);
    });

    it('should balance pools when all players have null default_pool', async () => {
      const players = createMockEventPlayers(8, eventId);
      players.forEach(p => { delete p.player.default_pool; });

      const event = createMockEventWithDetails(
        { id: eventId, qualification_round_enabled: false },
        players
      );

      (eventPlayerRepo.getPfaScoresBulk as jest.Mock).mockResolvedValue(new Map());

      const result = assignPoolsFromScores((await computePlayerScoresDb(pg, eventId, event)).scores);

      expect(result.every(row => row.defaultPool === 'B')).toBe(true);
      expect(result.filter(r => r.pool === 'A')).toHaveLength(4);
      expect(result.filter(r => r.pool === 'B')).toHaveLength(4);
    });
  });
});
