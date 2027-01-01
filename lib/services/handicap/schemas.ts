import { z } from 'zod';
import { isValidDistance } from '@/lib/utils/event-setup';
import { MAX_ZONES } from '@/lib/types/handicap';

/** Request schemas shared by the handicap routes (and their tests). */

const distanceFt = z.number().positive().max(999.99);

export const zoneDefinitionSchema = z.object({
  zone: z.number().int().min(1).max(MAX_ZONES),
  distance_ft: distanceFt,
});

export const zoneListSchema = z.array(zoneDefinitionSchema).min(2).max(MAX_ZONES);

export const handicapSettingsSchema = z.object({
  enabled: z.boolean(),
  default_zone: z.number().int().min(1).max(MAX_ZONES),
  demote_below_pct: z.number().min(0).max(100),
  promote_above_pct: z.number().min(0).max(100),
  min_putts: z.number().int().min(0).max(100000),
  min_matches: z.number().int().min(0).max(1000),
  window_putts: z.number().int().positive().max(100000).nullable(),
  auto_demote_enabled: z.boolean(),
}).refine((s) => s.demote_below_pct < s.promote_above_pct, {
  message: 'The demotion threshold must be below the promotion threshold',
}).refine((s) => s.min_putts > 0 || s.min_matches > 0, {
  message: 'At least one eligibility minimum must be greater than 0',
});

export const updateHandicapSettingsSchema = z.object({
  settings: handicapSettingsSchema,
  zones: zoneListSchema.optional(),
});

export const setPlayerZoneSchema = z.object({
  zone: z.number().int().min(1).max(MAX_ZONES),
  note: z.string().trim().min(1, 'A note is required').max(1000),
});

export const seedZonesSchema = z.object({
  assignments: z.array(z.object({
    player_id: z.uuid('Invalid player ID'),
    zone: z.number().int().min(1).max(MAX_ZONES),
  })).min(1, 'Choose at least one player').max(500),
  note: z.string().trim().max(1000).optional(),
});

export const resolveSuggestionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('apply'), note: z.string().trim().max(1000).nullable().optional() }),
  z.object({ action: z.literal('dismiss'), note: z.string().trim().min(1, 'A note is required to dismiss').max(1000) }),
]);

export const eventZoneDistancesSchema = z.object({
  zones: zoneListSchema,
  qualification_distance_ft: z.number().refine(isValidDistance, 'Enter 0.01 to 999.99 ft with up to 2 decimals').optional(),
});

export const entryHandicapSchema = z.object({
  putt_distance_ft: distanceFt.nullable().optional(),
  exclude_from_handicap: z.boolean().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
}).refine((patch) => Object.keys(patch).length > 0, { message: 'Nothing to update' });

export const confirmStartingZonesSchema = z.object({
  assignments: z.array(z.object({
    event_player_id: z.uuid('Invalid event player ID'),
    zone: z.number().int().min(1).max(MAX_ZONES),
    revision: z.string().trim().min(1, 'Revision is required').max(128),
    expected_zone: z.number().int().min(1).max(MAX_ZONES),
    expected_confirmed: z.boolean(),
  })).min(1, 'Choose at least one player').max(500)
    .refine(
      (rows) => new Set(rows.map((row) => row.event_player_id)).size === rows.length,
      { message: 'A player is listed more than once' }
    ),
});
