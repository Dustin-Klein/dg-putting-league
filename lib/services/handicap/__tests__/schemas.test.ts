import { DEFAULT_HANDICAP_SETTINGS } from '@/lib/types/handicap';
import {
  confirmStartingZonesSchema,
  eventZoneDistancesSchema,
  handicapSettingsSchema,
  seedZonesSchema,
} from '../schemas';

const PLAYER = '00000000-0000-4000-8000-000000000002';
const OTHER = '00000000-0000-4000-8000-000000000003';

describe('seedZonesSchema', () => {
  const row = { player_id: PLAYER, zone: 2 };

  it('accepts assignments with an optional, trimmed note', () => {
    expect(seedZonesSchema.parse({ assignments: [row], note: '  Cuts 7.3 / 10.3 ' }))
      .toEqual({ assignments: [row], note: 'Cuts 7.3 / 10.3' });
    expect(seedZonesSchema.safeParse({ assignments: Array(500).fill(row) }).success).toBe(true);
  });

  it.each([
    ['an empty list', { assignments: [] }],
    ['501 rows', { assignments: Array(501).fill(row) }],
    ['a bad uuid', { assignments: [{ player_id: 'nope', zone: 2 }] }],
    ['zone 0', { assignments: [{ player_id: PLAYER, zone: 0 }] }],
    ['a zone past the maximum', { assignments: [{ player_id: PLAYER, zone: 10 }] }],
    ['a long note', { assignments: [row], note: 'x'.repeat(1001) }],
  ])('refuses %s', (_name, body) => {
    expect(seedZonesSchema.safeParse(body).success).toBe(false);
  });
});

describe('confirmStartingZonesSchema', () => {
  const row = {
    event_player_id: PLAYER,
    zone: 2,
    revision: 'a'.repeat(64),
    expected_zone: 2,
    expected_confirmed: false,
  };
  const uniqueRows = (count: number) => Array.from({ length: count }, (_, i) => ({
    event_player_id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    zone: 2,
    revision: 'a'.repeat(64),
    expected_zone: 2,
    expected_confirmed: false,
  }));

  it('accepts valid unique assignments up to 500 rows', () => {
    expect(confirmStartingZonesSchema.parse({ assignments: [row] })).toEqual({ assignments: [row] });
    expect(confirmStartingZonesSchema.safeParse({ assignments: uniqueRows(500) }).success).toBe(true);
  });

  it.each([
    ['an empty list', { assignments: [] }],
    ['501 rows', { assignments: uniqueRows(501) }],
    ['duplicate event_player_id', { assignments: [row, { ...row, zone: 3 }] }],
    ['a bad uuid', { assignments: [{ ...row, event_player_id: 'nope' }] }],
    ['zone 0', { assignments: [{ ...row, zone: 0 }] }],
    ['zone past max', { assignments: [{ ...row, zone: 10 }] }],
    ['non-integer zone', { assignments: [{ ...row, zone: 2.5 }] }],
    ['blank revision', { assignments: [{ ...row, revision: '   ' }] }],
    ['overlong revision', { assignments: [{ ...row, revision: 'x'.repeat(129) }] }],
    ['missing expected_zone', { assignments: [{ event_player_id: PLAYER, zone: 2, revision: 'abc', expected_confirmed: false }] }],
    ['expected_zone 0', { assignments: [{ ...row, expected_zone: 0 }] }],
    ['expected_zone past max', { assignments: [{ ...row, expected_zone: 10 }] }],
    ['non-integer expected_zone', { assignments: [{ ...row, expected_zone: 2.5 }] }],
    ['missing expected_confirmed', { assignments: [{ event_player_id: PLAYER, zone: 2, revision: 'abc', expected_zone: 2 }] }],
    ['non-boolean expected_confirmed', { assignments: [{ ...row, expected_confirmed: 'false' }] }],
    ['missing assignments key', [row]],
    ['second row invalid', { assignments: [row, { ...row, event_player_id: OTHER, revision: '' }] }],
  ])('refuses %s', (_name, body) => {
    expect(confirmStartingZonesSchema.safeParse(body).success).toBe(false);
  });
});

it('accepts settings with or without the retired qualification switch and discards it', () => {
  const settings = handicapSettingsSchema.parse(DEFAULT_HANDICAP_SETTINGS);
  expect(settings).not.toHaveProperty('count_qualification_putts');
  expect(handicapSettingsSchema.parse(settings)).toEqual(settings);
});

it.each([0, 0.001, 12.345, 1000, null, 0.01, 999.99, undefined])('checks qualifying distance %s', (distance) => {
  const zones = [{ zone: 1, distance_ft: 21 }, { zone: 2, distance_ft: 27 }];
  expect(eventZoneDistancesSchema.safeParse({ zones, qualification_distance_ft: distance }).success)
    .toBe(distance === undefined || distance === 0.01 || distance === 999.99);
});
