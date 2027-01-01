import { DEFAULT_HANDICAP_SETTINGS, DEFAULT_ZONE_LADDER, type ZoneDefinition } from '@/lib/types/handicap';
import type { ZonePeriodRow } from '@/lib/repositories/handicap-repository.db';
import { hasNoZoneRecord, startingZoneRevision, suggestStartingZone } from '../decision';

const defaultThresholds = {
  promote_above_pct: DEFAULT_HANDICAP_SETTINGS.promote_above_pct,
  demote_below_pct: DEFAULT_HANDICAP_SETTINGS.demote_below_pct,
};

const fiveZones: ZoneDefinition[] = [
  { zone: 1, distance_ft: 15 },
  { zone: 2, distance_ft: 21 },
  { zone: 3, distance_ft: 27 },
  { zone: 4, distance_ft: 33 },
  { zone: 5, distance_ft: 39 },
];

describe('suggestStartingZone', () => {
  it.each([
    ['15/15 (100%) moves one zone farther', 15, 3],
    ['12/15 (80%) moves one zone farther', 12, 3],
    ['11/15 (73.33%) stays in the nearest zone', 11, 2],
    ['8/15 (53.33%) stays in the nearest zone', 8, 2],
    ['7/15 (46.67%) moves one zone closer', 7, 1],
    ['0/15 (0%) moves one zone closer', 0, 1],
  ])('at defaults with 15 putts from 27 ft: %s', (_label, puttsMade, expected) => {
    expect(suggestStartingZone(puttsMade, 15, 27, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(expected);
  });

  it.each([
    ['exact promote threshold (9/12 = 75%) stays', 9, 12, 2],
    ['just above promote threshold (10/12 = 83.33%) moves farther', 10, 12, 3],
    ['exact demote threshold (6/12 = 50%) stays', 6, 12, 2],
    ['just below demote threshold (5/12 = 41.67%) moves closer', 5, 12, 1],
  ])('uses strict threshold boundaries matching decideZoneChange: %s', (_label, made, attempted, expected) => {
    expect(suggestStartingZone(made, attempted, 27, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(expected);
  });

  it('clamps at the nearest and farthest zones', () => {
    expect(suggestStartingZone(0, 15, 21, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(1);
    expect(suggestStartingZone(7, 15, 21, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(1);
    expect(suggestStartingZone(12, 15, 21, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(2);

    expect(suggestStartingZone(15, 15, 33, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(3);
    expect(suggestStartingZone(12, 15, 33, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(3);
    expect(suggestStartingZone(7, 15, 33, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(2);
  });

  it('moves at most one zone on a wider ladder', () => {
    expect(suggestStartingZone(15, 15, 27, fiveZones, defaultThresholds)).toBe(4);
    expect(suggestStartingZone(10, 15, 27, fiveZones, defaultThresholds)).toBe(3);
    expect(suggestStartingZone(0, 15, 27, fiveZones, defaultThresholds)).toBe(2);
  });

  it('anchors to the zone nearest the shared distance (ties pick the closer zone)', () => {
    expect(suggestStartingZone(9, 15, 25, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(2);
    expect(suggestStartingZone(9, 15, 23, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(1);
    expect(suggestStartingZone(9, 15, 31, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(3);
    expect(suggestStartingZone(9, 15, 15, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(1);
    expect(suggestStartingZone(9, 15, 45, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(3);
    // Exact halfway tie (24 ft is 3 ft from 21 ft and 27 ft) picks Zone 1.
    expect(suggestStartingZone(9, 15, 24, DEFAULT_ZONE_LADDER, defaultThresholds)).toBe(1);
    // Decimal tie avoids floating-point drift.
    const decimalZones: ZoneDefinition[] = [
      { zone: 1, distance_ft: 21.1 },
      { zone: 2, distance_ft: 27.1 },
      { zone: 3, distance_ft: 33.1 },
    ];
    expect(suggestStartingZone(9, 15, 24.1, decimalZones, defaultThresholds)).toBe(1);
    // Unsorted zone input gives the same answer.
    expect(suggestStartingZone(12, 15, 27, [...DEFAULT_ZONE_LADDER].reverse(), defaultThresholds)).toBe(3);
  });

  it('uses the league thresholds rather than hardcoded defaults', () => {
    const custom = { promote_above_pct: 60, demote_below_pct: 40 };
    expect(suggestStartingZone(10, 15, 27, DEFAULT_ZONE_LADDER, custom)).toBe(3); // 66.67% > 60
    expect(suggestStartingZone(9, 15, 27, DEFAULT_ZONE_LADDER, custom)).toBe(2);  // 60% === 60
    expect(suggestStartingZone(6, 15, 27, DEFAULT_ZONE_LADDER, custom)).toBe(2);  // 40% === 40
    expect(suggestStartingZone(5, 15, 27, DEFAULT_ZONE_LADDER, custom)).toBe(1);  // 33.33% < 40
  });

  it('returns null with no attempted putts or no zones', () => {
    expect(suggestStartingZone(0, 0, 27, DEFAULT_ZONE_LADDER, defaultThresholds)).toBeNull();
    expect(suggestStartingZone(10, 15, 27, [], defaultThresholds)).toBeNull();
  });
});

describe('startingZoneRevision', () => {
  it('distinguishes a recorded 0 from a missing frame', () => {
    const empty = startingZoneRevision([]);
    const oneZero = startingZoneRevision([{ frame_number: 1, putts_made: 0 }]);
    const fourFrames = startingZoneRevision([
      { frame_number: 1, putts_made: 2 },
      { frame_number: 2, putts_made: 2 },
      { frame_number: 3, putts_made: 2 },
      { frame_number: 4, putts_made: 2 },
    ]);
    const fifthZero = startingZoneRevision([
      { frame_number: 1, putts_made: 2 },
      { frame_number: 2, putts_made: 2 },
      { frame_number: 3, putts_made: 2 },
      { frame_number: 4, putts_made: 2 },
      { frame_number: 5, putts_made: 0 },
    ]);

    expect(oneZero).not.toBe(empty);
    expect(fifthZero).not.toBe(fourFrames);
  });

  it('covers frame numbers and putts independently of input order', () => {
    const ordered = startingZoneRevision([
      { frame_number: 1, putts_made: 2 },
      { frame_number: 2, putts_made: 1 },
    ]);
    const reversed = startingZoneRevision([
      { frame_number: 2, putts_made: 1 },
      { frame_number: 1, putts_made: 2 },
    ]);
    const swapped = startingZoneRevision([
      { frame_number: 1, putts_made: 1 },
      { frame_number: 2, putts_made: 2 },
    ]);
    const shifted = startingZoneRevision([
      { frame_number: 1, putts_made: 2 },
      { frame_number: 3, putts_made: 1 },
    ]);

    expect(reversed).toBe(ordered);
    expect(swapped).not.toBe(ordered);
    expect(shifted).not.toBe(ordered);
  });
});

describe('hasNoZoneRecord', () => {
  const basePeriod: ZonePeriodRow = {
    id: '00000000-0000-4000-8000-000000000010',
    player_id: '00000000-0000-4000-8000-000000000011',
    league_id: '00000000-0000-4000-8000-000000000012',
    zone: 2,
    distance_ft: 27,
    started_at: '2026-10-08T00:00:00.000Z',
    start_reason: 'initial',
    started_by_event_id: null,
    started_by_user: null,
    ended_at: null,
    end_stats: null,
    note: null,
  };

  it('is true when there is no open period or an unchosen initial period with no zone activity', () => {
    expect(hasNoZoneRecord(undefined)).toBe(true);
    expect(hasNoZoneRecord({ period: null, has_zone_activity: false })).toBe(true);
    expect(hasNoZoneRecord({ period: basePeriod, has_zone_activity: false })).toBe(true);
  });

  it('is false when the period has zone activity or was chosen by an organizer elsewhere', () => {
    expect(hasNoZoneRecord({ period: basePeriod, has_zone_activity: true })).toBe(false);
    expect(hasNoZoneRecord({ period: basePeriod, has_zone_activity: true }, { confirmedHere: true })).toBe(false);
    expect(hasNoZoneRecord({
      period: { ...basePeriod, started_by_user: '00000000-0000-4000-8000-000000000099' },
      has_zone_activity: false,
    })).toBe(false);
  });

  it('is true for an organizer-chosen initial period when confirmed at this event', () => {
    expect(hasNoZoneRecord({
      period: { ...basePeriod, started_by_user: '00000000-0000-4000-8000-000000000099' },
      has_zone_activity: false,
    }, { confirmedHere: true })).toBe(true);
  });

  it.each(['manual', 'auto_promote', 'auto_demote', 'admin_demote', 'correction'] as const)(
    'is false for non-initial start_reason %s even when confirmedHere is true',
    (reason) => {
      expect(hasNoZoneRecord({
        period: { ...basePeriod, start_reason: reason },
        has_zone_activity: false,
      }, { confirmedHere: true })).toBe(false);
    }
  );
});
