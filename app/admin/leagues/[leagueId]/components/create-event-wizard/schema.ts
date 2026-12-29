import * as z from 'zod';
import { isFutureOrToday } from '@/lib/utils/date-utils';
import { BRACKET_FORMATS } from '@/lib/brackets/format';
import { TEAM_SIZE_MAX, TEAM_SIZE_MIN } from '@/lib/types/event';
import { isValidDistance, setupFieldApplies, type SetupAnswers } from '@/lib/utils/event-setup';
import { teamAssignmentOptions } from '@/lib/utils/team-utils';

const money = z.coerce.number().min(0, "Can't be negative").nullable().default(null);

type DistanceField = 'putt_distance_ft' | 'qualification_distance_ft';

const distanceIsValid = (field: DistanceField) => (values: Record<DistanceField, number | null> & SetupAnswers) =>
  values[field] === null || !setupFieldApplies(field, values) || isValidDistance(values[field]);

const distanceError = (field: DistanceField, name: string) => ({
  message: `Enter a ${name} distance from 0.01 to 999.99 ft, with up to 2 decimals`,
  path: [field],
  // Zod would otherwise skip it while a field on another step is invalid, and Next would pass it.
  when: () => true,
});

export const createEventSchema = z.object({
  event_date: z.date({ error: 'Choose a date for the event' })
    .refine((date) => isFutureOrToday(date), { message: 'Event date must be today or in the future' }),
  location: z.string().trim().max(200).optional(),
  lane_count: z.coerce.number().int('Whole lanes only').min(1, 'Must have at least 1 lane'),
  // Both distances are checked below, only when the form asks for them.
  putt_distance_ft: z.coerce.number(),
  access_code: z.string().trim().min(6, 'Access code must be at least 6 characters').max(50),
  qualification_round_enabled: z.boolean(),
  bracket_format: z.enum(BRACKET_FORMATS),
  double_grand_final: z.boolean(),
  third_place_match: z.boolean(),
  bracket_frame_count: z.coerce.number().int().min(1).max(10),
  qualification_frame_count: z.coerce.number().int().min(1).max(10),
  qualification_distance_ft: z.coerce.number().nullable().default(null),
  entry_fee_per_player: money,
  admin_fees: money,
  admin_fee_per_player: money,
  team_size: z.coerce.number().int().min(TEAM_SIZE_MIN).max(TEAM_SIZE_MAX),
  team_assignment: z.enum(['random_pairing', 'random_flat', 'manual']),
  handicap_enabled: z.boolean(),
}).refine(
  (values) => teamAssignmentOptions(values.team_size).some((option) => option.value === values.team_assignment),
  { message: 'Choose how teams are formed for this team size', path: ['team_assignment'] }
)
  .refine(distanceIsValid('putt_distance_ft'), distanceError('putt_distance_ft', 'putt'))
  .refine(distanceIsValid('qualification_distance_ft'), distanceError('qualification_distance_ft', 'qualifying'));

export type CreateEventFormValues = z.infer<typeof createEventSchema>;
export type CreateEventField = keyof CreateEventFormValues;
