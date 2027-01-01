/**
 * Qualification Service Tests
 *
 * Tests for qualification scoring functions:
 * - getPlayersForQualification()
 * - getPlayerQualificationData()
 * - recordQualificationScore()
 * - getEventQualificationStatus()
 * - getBatchPlayerQualificationData()
 */

import {
  BadRequestError,
  NotFoundError,
  ForbiddenError,
} from '@/lib/errors';
import {
  createMockSupabaseClient,
  createMockEvent,
  createMockEventPlayer,
  createMockQualificationRound,
  createMockQualificationFrame,
  MockSupabaseClient,
} from './test-utils';

// Mock dependencies
jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
}));

jest.mock('@/lib/repositories/event-repository.db', () => ({
  getEventByAccessCode: jest.fn(),
}));

// Access-code authorization is covered by auth-service tests; here it resolves
// whatever event the repository mock returns, with the mock client as `db`.
jest.mock('@/lib/services/auth', () => {
  const { NotFoundError: MockNotFoundError } = jest.requireActual('@/lib/errors');
  const repo = jest.requireMock('@/lib/repositories/event-repository.db');
  const server = jest.requireMock('@/lib/supabase/server');
  return {
    authorizeAccessCode: jest.fn(async (code: string) => {
      const event = await repo.getEventByAccessCode(null, code);
      if (!event) {
        throw new MockNotFoundError('Invalid access code or event is not accepting qualification scores');
      }
      return { event, pg: await server.createClient() };
    }),
    authorizeEventAdmin: jest.fn(async () => ({ user: { id: 'admin-1' }, pg: await server.createClient() })),
  };
});

jest.mock('@/lib/db/tx', () => ({
  withTransaction: jest.fn(async (ex, fn) => fn(ex)),
}));

jest.mock('@/lib/repositories/qualification-repository.db', () => ({
  getOrCreateQualificationRound: jest.fn(),
  getPaidEventPlayers: jest.fn(),
  getQualificationFrameAggregations: jest.fn(),
  getPlayerQualificationFrames: jest.fn(),
  recordQualificationFrame: jest.fn(),
  updateQualificationRoundStatus: jest.fn(),
  getQualificationRoundFull: jest.fn(),
  getEventPlayersQualificationStatus: jest.fn(),
  getQualificationFramesBulk: jest.fn(),
  lockQualificationEvent: jest.fn(),
  getQualificationEvent: jest.fn(),
  recordQualificationFrames: jest.fn(),
}));

jest.mock('@/lib/repositories/event-player-repository.db', () => ({
  getEventPlayer: jest.fn(),
  getEventPlayersBulk: jest.fn(),
  lockEventPlayerPayment: jest.fn(),
}));

// Import after mocking
import { createClient } from '@/lib/supabase/server';
import { authorizeEventAdmin } from '@/lib/services/auth';
import * as eventRepo from '@/lib/repositories/event-repository.db';
import * as qualificationRepo from '@/lib/repositories/qualification-repository.db';
import * as eventPlayerRepo from '@/lib/repositories/event-player-repository.db';
import {
  getPlayersForQualification,
  getPlayerQualificationData,
  recordQualificationScore,
  getEventQualificationStatus,
  getBatchPlayerQualificationData,
  getEntryQualification,
  saveEntryQualification,
} from '../qualification/qualification-service';

describe('Qualification Service', () => {
  let mockSupabase: MockSupabaseClient;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSupabase = createMockSupabaseClient();
    (createClient as jest.Mock).mockResolvedValue(mockSupabase);
  });


  describe('getPlayersForQualification', () => {
    const accessCode = 'ABC123';

    it('should return players with qualification status', async () => {
      const mockEvent = createMockEvent({
        id: 'event-123',
        qualification_round_enabled: true,
      });
      const mockRound = createMockQualificationRound({ frame_count: 10 });
      const mockPlayers = [
        {
          id: 'ep-1',
          player_id: 'p-1',
          player: {
            full_name: 'Player One',
            nickname: 'P1',
            player_number: 1,
          },
        },
        {
          id: 'ep-2',
          player_id: 'p-2',
          player: {
            full_name: 'Player Two',
            nickname: null,
            player_number: 2,
          },
        },
      ];

      const frameAggregations = {
        'ep-1': { count: 10, totalPoints: 25 },
        'ep-2': { count: 5, totalPoints: 12 },
      };

      (eventRepo.getEventByAccessCode as jest.Mock).mockResolvedValue(
        mockEvent
      );
      (qualificationRepo.getOrCreateQualificationRound as jest.Mock).mockResolvedValue(
        mockRound
      );
      (qualificationRepo.getPaidEventPlayers as jest.Mock).mockResolvedValue(mockPlayers);
      (qualificationRepo.getQualificationFrameAggregations as jest.Mock).mockResolvedValue(
        frameAggregations
      );

      const result = await getPlayersForQualification(accessCode);

      expect(qualificationRepo.getOrCreateQualificationRound).toHaveBeenCalledWith(
        mockSupabase,
        mockEvent.id,
        mockEvent.qualification_frame_count
      );

      expect(result).toHaveLength(2);
      expect(result[0]).toMatchObject({
        event_player_id: 'ep-1',
        full_name: 'Player One',
        frames_completed: 10,
        total_frames_required: 10,
        total_points: 25,
        is_complete: true,
      });
      expect(result[1]).toMatchObject({
        event_player_id: 'ep-2',
        frames_completed: 5,
        is_complete: false,
      });
    });

    it('should handle players with no frames', async () => {
      const mockEvent = createMockEvent({ id: 'event-123' });
      const mockRound = createMockQualificationRound({ frame_count: 10 });
      const mockPlayers = [
        {
          id: 'ep-1',
          player_id: 'p-1',
          player: { full_name: 'Player One', nickname: null, player_number: null },
        },
      ];

      (eventRepo.getEventByAccessCode as jest.Mock).mockResolvedValue(
        mockEvent
      );
      (qualificationRepo.getOrCreateQualificationRound as jest.Mock).mockResolvedValue(
        mockRound
      );
      (qualificationRepo.getPaidEventPlayers as jest.Mock).mockResolvedValue(mockPlayers);
      (qualificationRepo.getQualificationFrameAggregations as jest.Mock).mockResolvedValue(
        {}
      );

      const result = await getPlayersForQualification(accessCode);

      expect(result[0].frames_completed).toBe(0);
      expect(result[0].total_points).toBe(0);
      expect(result[0].is_complete).toBe(false);
    });

    it('does not query qualification data when the access code is unauthorized', async () => {
      (eventRepo.getEventByAccessCode as jest.Mock).mockResolvedValue(null);

      await expect(getPlayersForQualification(accessCode)).rejects.toThrow(NotFoundError);
      expect(qualificationRepo.getOrCreateQualificationRound).not.toHaveBeenCalled();
      expect(qualificationRepo.getPaidEventPlayers).not.toHaveBeenCalled();
    });
  });

  describe('getPlayerQualificationData', () => {
    const accessCode = 'ABC123';
    const eventPlayerId = 'ep-123';

    it('should return player qualification data', async () => {
      const mockEvent = createMockEvent({ id: 'event-123', status: 'pre-bracket', qualification_round_enabled: true });
      const mockEventPlayer = createMockEventPlayer({
        id: eventPlayerId,
        event_id: 'event-123',
        payment_type: 'cash',
      });
      const mockRound = createMockQualificationRound({ frame_count: 10 });
      const mockFrames = [
        createMockQualificationFrame({ frame_number: 1, points_earned: 3 }),
        createMockQualificationFrame({ frame_number: 2, points_earned: 2 }),
      ];

      (eventRepo.getEventByAccessCode as jest.Mock).mockResolvedValue(
        mockEvent
      );
      (eventPlayerRepo.getEventPlayer as jest.Mock).mockResolvedValue(mockEventPlayer);
      (qualificationRepo.getOrCreateQualificationRound as jest.Mock).mockResolvedValue(
        mockRound
      );
      (qualificationRepo.getPlayerQualificationFrames as jest.Mock).mockResolvedValue(
        mockFrames
      );

      const result = await getPlayerQualificationData(accessCode, eventPlayerId);

      expect(qualificationRepo.getOrCreateQualificationRound).toHaveBeenCalledWith(
        mockSupabase,
        mockEvent.id,
        mockEvent.qualification_frame_count
      );

      expect(result.event).toMatchObject({ id: mockEvent.id, event_date: mockEvent.event_date, status: 'pre-bracket' });
      expect(result.event).not.toHaveProperty('access_code');
      expect(result.player.frames_completed).toBe(2);
      expect(result.player.total_points).toBe(5);
      expect(result.player.is_complete).toBe(false);
      expect(result.frames).toEqual(mockFrames);
      expect(result.nextFrameNumber).toBe(3);

      (qualificationRepo.getPlayerQualificationFrames as jest.Mock).mockResolvedValue([mockFrames[1]]);
      expect((await getPlayerQualificationData(accessCode, eventPlayerId)).nextFrameNumber).toBe(1);
    });

    it('should throw ForbiddenError when player belongs to different event', async () => {
      const mockEvent = createMockEvent({ id: 'event-123' });
      const mockEventPlayer = createMockEventPlayer({
        id: eventPlayerId,
        event_id: 'different-event',
        payment_type: 'cash',
      });

      (eventRepo.getEventByAccessCode as jest.Mock).mockResolvedValue(
        mockEvent
      );
      (eventPlayerRepo.getEventPlayer as jest.Mock).mockResolvedValue(mockEventPlayer);

      await expect(
        getPlayerQualificationData(accessCode, eventPlayerId)
      ).rejects.toThrow(ForbiddenError);
      await expect(
        getPlayerQualificationData(accessCode, eventPlayerId)
      ).rejects.toThrow('Player does not belong to this event');
    });

    it('should throw BadRequestError when player has not paid', async () => {
      const mockEvent = createMockEvent({ id: 'event-123' });
      const mockEventPlayer = createMockEventPlayer({
        id: eventPlayerId,
        event_id: 'event-123',
        payment_type: null,
      });

      (eventRepo.getEventByAccessCode as jest.Mock).mockResolvedValue(
        mockEvent
      );
      (eventPlayerRepo.getEventPlayer as jest.Mock).mockResolvedValue(mockEventPlayer);

      await expect(
        getPlayerQualificationData(accessCode, eventPlayerId)
      ).rejects.toThrow(BadRequestError);
      await expect(
        getPlayerQualificationData(accessCode, eventPlayerId)
      ).rejects.toThrow('Player must be marked as paid');
    });

    it('does not query an event player when the access code is unauthorized', async () => {
      (eventRepo.getEventByAccessCode as jest.Mock).mockResolvedValue(null);

      const result = getPlayerQualificationData('INVALID', eventPlayerId);
      await expect(result).rejects.toThrow(NotFoundError);
      await expect(result).rejects.toThrow('Invalid access code or event is not accepting qualification scores');
      expect(eventPlayerRepo.getEventPlayer).not.toHaveBeenCalled();
    });
  });

  describe('recordQualificationScore', () => {
    const accessCode = 'ABC123';
    const eventPlayerId = 'ep-123';
    const frameNumber = 1;
    const puttsMade = 2;

    beforeEach(() => {
      const mockEvent = createMockEvent({
        id: 'event-123',
        bonus_point_enabled: true,
      });
      const mockEventPlayer = createMockEventPlayer({
        id: eventPlayerId,
        event_id: 'event-123',
        payment_type: 'cash',
      });
      const mockRound = createMockQualificationRound({
        id: 'round-123',
        frame_count: 10,
        status: 'not_started',
      });

      (eventRepo.getEventByAccessCode as jest.Mock).mockResolvedValue(
        mockEvent
      );
      (eventPlayerRepo.getEventPlayer as jest.Mock).mockResolvedValue(mockEventPlayer);
      (qualificationRepo.getOrCreateQualificationRound as jest.Mock).mockResolvedValue(
        mockRound
      );
      (qualificationRepo.getPlayerQualificationFrames as jest.Mock).mockResolvedValue([]);
      (qualificationRepo.lockQualificationEvent as jest.Mock).mockResolvedValue({
        status: 'pre-bracket',
        qualification_round_enabled: true,
        qualification_frame_count: 5,
        bonus_point_enabled: true,
      });
    });

    it('rejects the write when the event left qualification after authorization', async () => {
      (qualificationRepo.lockQualificationEvent as jest.Mock).mockResolvedValue({
        status: 'bracket',
        qualification_round_enabled: true,
        qualification_frame_count: 10,
        bonus_point_enabled: true,
      });

      await expect(recordQualificationScore(accessCode, eventPlayerId, frameNumber, puttsMade)).rejects.toThrow(
        'Event is not accepting qualification scores'
      );
      expect(qualificationRepo.recordQualificationFrame).not.toHaveBeenCalled();
    });

    it('should record qualification score successfully', async () => {
      const mockFrame = createMockQualificationFrame({
        frame_number: frameNumber,
        putts_made: puttsMade,
        points_earned: 2,
      });

      (qualificationRepo.recordQualificationFrame as jest.Mock).mockResolvedValue(
        mockFrame
      );
      (qualificationRepo.updateQualificationRoundStatus as jest.Mock).mockResolvedValue(
        undefined
      );

      const result = await recordQualificationScore(
        accessCode,
        eventPlayerId,
        frameNumber,
        puttsMade
      );

      expect(qualificationRepo.getOrCreateQualificationRound).toHaveBeenCalledWith(
        mockSupabase,
        'event-123',
        5
      );

      expect(result.frame).toEqual(mockFrame);
      expect(qualificationRepo.recordQualificationFrame).toHaveBeenCalled();
      expect(qualificationRepo.updateQualificationRoundStatus).toHaveBeenCalledWith(
        mockSupabase,
        'event-123',
        'round-123',
        'in_progress'
      );
    });

    it('should throw BadRequestError for invalid putts (negative)', async () => {
      await expect(
        recordQualificationScore(accessCode, eventPlayerId, frameNumber, -1)
      ).rejects.toThrow(BadRequestError);
      await expect(
        recordQualificationScore(accessCode, eventPlayerId, frameNumber, -1)
      ).rejects.toThrow('Putts must be between 0 and 3');
    });

    it('should throw BadRequestError for invalid putts (> 3)', async () => {
      await expect(
        recordQualificationScore(accessCode, eventPlayerId, frameNumber, 4)
      ).rejects.toThrow(BadRequestError);
    });

    it('should throw BadRequestError when exceeding frame count', async () => {
      (qualificationRepo.getPlayerQualificationFrames as jest.Mock).mockResolvedValue([
        createMockQualificationFrame({ frame_number: 1 }),
        createMockQualificationFrame({ frame_number: 2 }),
        createMockQualificationFrame({ frame_number: 3 }),
        createMockQualificationFrame({ frame_number: 4 }),
        createMockQualificationFrame({ frame_number: 5 }),
        createMockQualificationFrame({ frame_number: 6 }),
        createMockQualificationFrame({ frame_number: 7 }),
        createMockQualificationFrame({ frame_number: 8 }),
        createMockQualificationFrame({ frame_number: 9 }),
        createMockQualificationFrame({ frame_number: 10 }),
      ]);

      await expect(
        recordQualificationScore(accessCode, eventPlayerId, 11, puttsMade)
      ).rejects.toThrow(BadRequestError);
      await expect(
        recordQualificationScore(accessCode, eventPlayerId, 11, puttsMade)
      ).rejects.toThrow('Player has already completed all 10 qualification frames');
    });

    it('should throw BadRequestError for invalid frame number', async () => {
      await expect(
        recordQualificationScore(accessCode, eventPlayerId, 0, puttsMade)
      ).rejects.toThrow(BadRequestError);
      await expect(
        recordQualificationScore(accessCode, eventPlayerId, 0, puttsMade)
      ).rejects.toThrow('Frame number must be between 1 and 10');
    });

    it('should allow updating existing frame', async () => {
      const existingFrame = createMockQualificationFrame({ frame_number: 1 });
      (qualificationRepo.getPlayerQualificationFrames as jest.Mock).mockResolvedValue([
        existingFrame,
      ]);

      const updatedFrame = createMockQualificationFrame({
        frame_number: 1,
        putts_made: 3,
        points_earned: 4,
      });
      (qualificationRepo.recordQualificationFrame as jest.Mock).mockResolvedValue(
        updatedFrame
      );

      const result = await recordQualificationScore(
        accessCode,
        eventPlayerId,
        1,
        3
      );

      expect(result.frame.putts_made).toBe(3);
    });

    it('should calculate bonus points correctly', async () => {
      const mockFrame = createMockQualificationFrame({
        frame_number: frameNumber,
        putts_made: 3,
        points_earned: 4, // Bonus enabled
      });

      (qualificationRepo.recordQualificationFrame as jest.Mock).mockResolvedValue(
        mockFrame
      );

      await recordQualificationScore(accessCode, eventPlayerId, frameNumber, 3);

      expect(qualificationRepo.recordQualificationFrame).toHaveBeenCalledWith(
        mockSupabase,
        expect.objectContaining({
          pointsEarned: 4, // 3 putts + bonus = 4 points
        })
      );
    });
  });

  describe('getEventQualificationStatus', () => {
    const eventId = 'event-123';

    it('should return qualification status', async () => {
      const mockRound = createMockQualificationRound({
        id: 'round-123',
        frame_count: 10,
        status: 'in_progress',
      });
      const mockPlayerStatus = [
        {
          event_player_id: 'ep-1',
          full_name: 'Player One',
          frames_completed: 10,
          is_complete: true,
        },
        {
          event_player_id: 'ep-2',
          full_name: 'Player Two',
          frames_completed: 5,
          is_complete: false,
        },
      ];

      (qualificationRepo.getQualificationRoundFull as jest.Mock).mockResolvedValue(
        mockRound
      );
      (qualificationRepo.getEventPlayersQualificationStatus as jest.Mock).mockResolvedValue(
        mockPlayerStatus
      );

      const result = await getEventQualificationStatus(eventId);

      expect(result.round).toEqual(mockRound);
      expect(result.players).toEqual(mockPlayerStatus);
      expect(result.allComplete).toBe(false);
    });

    it('should return allComplete true when all players finished', async () => {
      const mockRound = createMockQualificationRound({ status: 'in_progress' });
      const mockPlayerStatus = [
        { event_player_id: 'ep-1', is_complete: true },
        { event_player_id: 'ep-2', is_complete: true },
      ];

      (qualificationRepo.getQualificationRoundFull as jest.Mock).mockResolvedValue(
        mockRound
      );
      (qualificationRepo.getEventPlayersQualificationStatus as jest.Mock).mockResolvedValue(
        mockPlayerStatus
      );

      const result = await getEventQualificationStatus(eventId);

      expect(result.allComplete).toBe(true);
    });

    it('should return empty state when no qualification round', async () => {
      (qualificationRepo.getQualificationRoundFull as jest.Mock).mockResolvedValue(null);

      const result = await getEventQualificationStatus(eventId);

      expect(result.round).toBeNull();
      expect(result.players).toEqual([]);
      expect(result.allComplete).toBe(false);
    });

    it('does not query qualification data when admin authorization fails', async () => {
      (authorizeEventAdmin as jest.Mock).mockRejectedValueOnce(new ForbiddenError('Insufficient permissions'));

      await expect(getEventQualificationStatus(eventId)).rejects.toThrow(ForbiddenError);
      expect(qualificationRepo.getQualificationRoundFull).not.toHaveBeenCalled();
    });
  });

  describe('saveEntryQualification', () => {
    const scores = [{ frameNumber: 1, puttsMade: 3, expectedPuttsMade: null }];

    it('records the admin and recomputed points', async () => {
      (qualificationRepo.lockQualificationEvent as jest.Mock).mockResolvedValue({
        status: 'pre-bracket', qualification_round_enabled: true, qualification_frame_count: 5,
        qualification_distance_ft: null, bonus_point_enabled: true,
      });
      (eventPlayerRepo.getEventPlayer as jest.Mock).mockResolvedValue(createMockEventPlayer({ payment_type: 'cash' }));
      (qualificationRepo.getOrCreateQualificationRound as jest.Mock).mockResolvedValue(createMockQualificationRound({ frame_count: 5 }));
      (qualificationRepo.getPlayerQualificationFrames as jest.Mock).mockResolvedValue([]);
      (eventPlayerRepo.lockEventPlayerPayment as jest.Mock).mockResolvedValue({ payment_type: 'cash' });

      await saveEntryQualification('event-123', 'ep-1', scores);
      expect(qualificationRepo.recordQualificationFrames).toHaveBeenCalledWith(mockSupabase, [
        expect.objectContaining({ eventPlayerId: 'ep-1', puttsMade: 3, pointsEarned: 4, recordedBy: 'admin-1' }),
      ]);
    });

    it('reads and writes nothing for a non-admin', async () => {
      const refused = new ForbiddenError('Insufficient permissions');
      (authorizeEventAdmin as jest.Mock).mockRejectedValueOnce(refused).mockRejectedValueOnce(refused);
      await expect(saveEntryQualification('event-123', 'ep-1', scores)).rejects.toThrow(ForbiddenError);
      await expect(getEntryQualification('event-123', 'ep-1')).rejects.toThrow(ForbiddenError);
      expect(qualificationRepo.lockQualificationEvent).not.toHaveBeenCalled();
      expect(qualificationRepo.getQualificationEvent).not.toHaveBeenCalled();    });
  });

  describe('getBatchPlayerQualificationData', () => {
    const accessCode = 'ABC123';
    const eventPlayerIds = ['ep-1', 'ep-2'];

    it('should return batch qualification data', async () => {
      const mockEvent = createMockEvent({ id: 'event-123' });
      const mockRound = createMockQualificationRound({
        id: 'round-123',
        frame_count: 10,
      });
      const mockEventPlayers = [
        createMockEventPlayer({
          id: 'ep-1',
          event_id: 'event-123',
          payment_type: 'cash',
        }),
        createMockEventPlayer({
          id: 'ep-2',
          event_id: 'event-123',
          payment_type: 'cash',
        }),
      ];

      const mockFramesByPlayer = {
        'ep-1': [
          createMockQualificationFrame({ frame_number: 1, points_earned: 3 }),
          createMockQualificationFrame({ frame_number: 2, points_earned: 2 }),
        ],
        'ep-2': [],
      };

      (eventRepo.getEventByAccessCode as jest.Mock).mockResolvedValue(
        mockEvent
      );
      (qualificationRepo.getOrCreateQualificationRound as jest.Mock).mockResolvedValue(
        mockRound
      );
      (eventPlayerRepo.getEventPlayersBulk as jest.Mock).mockResolvedValue(
        mockEventPlayers
      );
      (qualificationRepo.getQualificationFramesBulk as jest.Mock).mockResolvedValue(
        mockFramesByPlayer
      );

      const result = await getBatchPlayerQualificationData(accessCode, eventPlayerIds);

      expect(qualificationRepo.getOrCreateQualificationRound).toHaveBeenCalledWith(
        mockSupabase,
        mockEvent.id,
        mockEvent.qualification_frame_count
      );

      expect(result.event).toMatchObject({ id: mockEvent.id, event_date: mockEvent.event_date });
      expect(result.round.id).toBe('round-123');
      expect(result.players).toHaveLength(2);
      expect(result.players[0].frames_completed).toBe(2);
      expect(result.players[0].total_points).toBe(5);
      expect(result.players[1].frames_completed).toBe(0);
    });

    it('should filter out invalid players', async () => {
      const mockEvent = createMockEvent({ id: 'event-123' });
      const mockRound = createMockQualificationRound({ frame_count: 10 });
      const mockEventPlayers = [
        createMockEventPlayer({
          id: 'ep-1',
          event_id: 'event-123',
          payment_type: 'cash',
        }),
        createMockEventPlayer({
          id: 'ep-2',
          event_id: 'different-event', // Wrong event
          payment_type: 'cash',
        }),
        createMockEventPlayer({
          id: 'ep-3',
          event_id: 'event-123',
          payment_type: null, // Not paid
        }),
      ];

      (eventRepo.getEventByAccessCode as jest.Mock).mockResolvedValue(
        mockEvent
      );
      (qualificationRepo.getOrCreateQualificationRound as jest.Mock).mockResolvedValue(
        mockRound
      );
      (eventPlayerRepo.getEventPlayersBulk as jest.Mock).mockResolvedValue(
        mockEventPlayers
      );
      (qualificationRepo.getQualificationFramesBulk as jest.Mock).mockResolvedValue({});

      const result = await getBatchPlayerQualificationData(accessCode, [
        'ep-1',
        'ep-2',
        'ep-3',
      ]);

      expect(result.players).toHaveLength(1);
      expect(result.players[0].event_player_id).toBe('ep-1');
    });

    it('should return empty players when none are valid', async () => {
      const mockEvent = createMockEvent({ id: 'event-123' });
      const mockRound = createMockQualificationRound({ frame_count: 10 });

      (eventRepo.getEventByAccessCode as jest.Mock).mockResolvedValue(
        mockEvent
      );
      (qualificationRepo.getOrCreateQualificationRound as jest.Mock).mockResolvedValue(
        mockRound
      );
      (eventPlayerRepo.getEventPlayersBulk as jest.Mock).mockResolvedValue([]);

      const result = await getBatchPlayerQualificationData(accessCode, eventPlayerIds);

      expect(result.players).toEqual([]);
    });

    it('does not query players when the access code is unauthorized', async () => {
      (eventRepo.getEventByAccessCode as jest.Mock).mockResolvedValue(null);

      await expect(getBatchPlayerQualificationData(accessCode, eventPlayerIds)).rejects.toThrow(NotFoundError);
      expect(eventPlayerRepo.getEventPlayersBulk).not.toHaveBeenCalled();
    });
  });
});
