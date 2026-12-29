import { BadRequestError, ConflictError } from '@/lib/errors';

jest.mock('@/lib/services/auth', () => ({
  authorizeEventAdmin: jest.fn(async () => ({ pg: { kind: 'pg' } })),
  authorizeLeagueAdmin: jest.fn(),
}));
jest.mock('@/lib/db/tx', () => ({
  withTransaction: jest.fn(async (pg, fn) => fn(pg)),
  lockEvent: jest.fn(),
  lockLeagueHandicap: jest.fn(),
}));
jest.mock('@/lib/repositories/handicap-repository.db');
jest.mock('@/lib/repositories/event-repository.db');
jest.mock('../evaluate', () => ({ getEvaluationSummary: jest.fn(async () => null) }));

import * as handicapDb from '@/lib/repositories/handicap-repository.db';
import * as eventDb from '@/lib/repositories/event-repository.db';
import { getEventHandicap, updateEventZoneDistances } from '../settings-service';

const EVENT = '00000000-0000-4000-8000-000000000003';

function setup(status: string, hasFrames: boolean, handicapEnabled = true) {
  jest.mocked(handicapDb.getEventHandicapContext).mockResolvedValue(
    { league_id: 'league', status, handicap_enabled: handicapEnabled, qualification_distance_ft: null } as never
  );
  jest.mocked(handicapDb.eventHasFrames).mockResolvedValue(hasFrames);
  jest.mocked(handicapDb.getEventZoneDistances).mockResolvedValue([]);
  jest.mocked(handicapDb.getLeagueZones).mockResolvedValue([]);
  jest.mocked(eventDb.getEventBracketConfig).mockResolvedValue({ status } as never);
}

describe('why an event distances are fixed', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([
    ['created', false, true, null],
    ['pre-bracket', true, true, 'frames'],
    ['bracket', false, true, 'bracket_started'],
    ['bracket', true, true, 'bracket_started'],
    ['completed', true, true, 'bracket_started'],
    ['created', false, false, 'handicaps_off'],
  ])('%s, frames: %s, handicaps: %s -> %s', async (status, hasFrames, enabled, reason) => {
    setup(status, hasFrames, enabled);
    await expect(getEventHandicap(EVENT)).resolves.toMatchObject({
      editable: reason === null,
      locked_reason: reason,
    });
  });

  it.each([true, false])('refuses adding a shared distance to an existing event (zones: %s)', async enabled => {
    setup('created', false, enabled);
    await expect(updateEventZoneDistances(EVENT, [], 27)).rejects.toThrow(BadRequestError);
  });

  it.each([
    ['pre-bracket', true, true, ConflictError, /first frame/],
    ['bracket', false, true, ConflictError, /bracket play has started/],
    ['created', false, false, BadRequestError, /does not use handicaps/],
  ])('refuses a change: %s, frames: %s, handicaps: %s', async (status, hasFrames, enabled, type, message) => {
    setup(status, hasFrames, enabled);
    const change = updateEventZoneDistances(EVENT, []);
    await expect(change).rejects.toThrow(type);
    await expect(change).rejects.toThrow(message);
    expect(handicapDb.replaceEventZoneDistances).not.toHaveBeenCalled();
  });
});
