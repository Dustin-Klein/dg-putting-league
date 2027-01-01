import { addDays, startOfDay } from 'date-fns';
import { SHARED_QUALIFICATION_ENABLED } from '@/lib/constants/event';
import type { BracketFormat } from '@/lib/brackets/format';
import type { TeamAssignment } from '@/lib/types/event';
import type { ZoneDefinition } from '@/lib/types/handicap';
import { formatForDatabase } from './date-utils';
import { TEAM_SIZE_LABELS, teamAssignmentOptions } from './team-utils';

/** The settings an organizer chooses when creating an event (everything but date, place and code). */
export interface EventSetupValues {
  lane_count: number;
  putt_distance_ft: number;
  qualification_round_enabled: boolean;
  qualification_frame_count: number;
  /** Zone nights only: where everyone qualifies from. Null follows the league's starting zone. */
  qualification_distance_ft: number | null;
  bracket_frame_count: number;
  bracket_format: BracketFormat;
  /** Double elimination only. */
  double_grand_final: boolean;
  /** Single elimination only. */
  third_place_match: boolean;
  team_size: number;
  team_assignment: TeamAssignment;
  entry_fee_per_player: number | null;
  admin_fees: number | null;
  admin_fee_per_player: number | null;
  /** Players putt from their handicap zone; only possible when the league uses handicaps. */
  handicap_enabled: boolean;
}

export interface EventSetupContext {
  /** The league uses distance handicaps, so its events can putt from players' zones. */
  leagueHandicaps: boolean;
  /** The league ladder a new handicap event starts from. */
  zones: readonly ZoneDefinition[];
  /** The zone new players start in. */
  default_zone: number;
}

export const DEFAULT_EVENT_SETUP: Omit<EventSetupValues, 'handicap_enabled'> = {
  lane_count: 1,
  putt_distance_ft: 15,
  qualification_round_enabled: false,
  qualification_frame_count: 5,
  qualification_distance_ft: null,
  bracket_frame_count: 5,
  bracket_format: 'double_elimination',
  double_grand_final: true,
  third_place_match: false,
  team_size: 2,
  team_assignment: 'random_pairing',
  entry_fee_per_player: null,
  admin_fees: null,
  admin_fee_per_player: null,
};

/** A new event's starting settings; a handicap league's events use handicaps unless the organizer opts out. */
export function defaultEventSetup(ctx: EventSetupContext): EventSetupValues {
  return { ...DEFAULT_EVENT_SETUP, handicap_enabled: ctx.leagueHandicaps };
}

/** Whether the organizer chooses how teams form; singles has only one way. */
export function teamAssignmentApplies(teamSize: number): boolean {
  return teamAssignmentOptions(teamSize).length > 1;
}

/** Settings that only matter given other answers; everything else always applies. */
export type ConditionalSetupField = 'team_assignment' | 'qualification_frame_count' | 'qualification_distance_ft' | 'putt_distance_ft';

export type SetupAnswers = Pick<EventSetupValues, 'team_size' | 'qualification_round_enabled' | 'handicap_enabled'>;

export function setupFieldApplies(field: ConditionalSetupField, values: SetupAnswers): boolean {
  switch (field) {
    case 'team_assignment':
      return teamAssignmentApplies(values.team_size);
    case 'qualification_frame_count':
      return values.qualification_round_enabled;
    case 'qualification_distance_ft':
      return SHARED_QUALIFICATION_ENABLED && values.qualification_round_enabled && values.handicap_enabled;
    case 'putt_distance_ft':
      return !values.handicap_enabled;
  }
}

/** What the event API accepts and the database stores exactly. */
export function isValidDistance(distanceFt: number): boolean {
  return distanceFt >= 0.01 && distanceFt <= 999.99 && Number(distanceFt.toFixed(2)) === distanceFt;
}

/** The league distance of the zone new players start in. */
export function startingZoneDistance(ctx: EventSetupContext): number | null {
  return ctx.zones.find((zone) => zone.zone === ctx.default_zone)?.distance_ft ?? null;
}

/** Where everyone qualifies from on a new zone night; null when the event doesn't ask. */
export function qualificationDistance(
  values: SetupAnswers & Pick<EventSetupValues, 'qualification_distance_ft'>,
  ctx: EventSetupContext
): number | null {
  if (!setupFieldApplies('qualification_distance_ft', values)) return null;
  const distance = values.qualification_distance_ft ?? startingZoneDistance(ctx);
  return distance === null ? null : Number(distance);
}

/** "5-frame qualification", or "5-frame qualification from 27 ft" on a zone night with a shared distance. */
export function qualificationLabel(frames: number, distanceFt: number | null): string {
  return `${frames}-frame qualification${distanceFt ? ` from ${distanceFt} ft` : ''}`;
}

type BracketFormatValues = Pick<EventSetupValues, 'bracket_format' | 'double_grand_final' | 'third_place_match'>;

/** "double elimination with a bracket reset", "single elimination with a third-place match", … */
export function bracketFormatPhrase(values: BracketFormatValues): string {
  if (values.bracket_format === 'single_elimination') {
    return values.third_place_match ? 'single elimination with a third-place match' : 'single elimination';
  }
  return values.double_grand_final ? 'double elimination with a bracket reset' : 'double elimination without a bracket reset';
}

/** "$10" for whole dollars, "$10.50" otherwise. */
export function formatMoney(amount: number): string {
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
}

/** "21 / 27 / 33 ft" in zone order. */
export function zoneLadderLabel(zones: readonly ZoneDefinition[]): string {
  return `${[...zones].sort((a, b) => a.zone - b.zone).map((zone) => zone.distance_ft).join(' / ')} ft`;
}

/** How teams form, in words that finish "Doubles, …". Null when there is no choice (singles). */
export function teamAssignmentPhrase(teamSize: number, assignment: TeamAssignment): string | null {
  if (!teamAssignmentApplies(teamSize)) return null;
  return {
    random_pairing: 'one from each pool',
    random_flat: 'drawn at random',
    manual: 'teams picked by you',
  }[assignment];
}

export function teamSizeLabel(teamSize: number): string {
  return TEAM_SIZE_LABELS[teamSize] ?? `Teams of ${teamSize}`;
}

/** "Doubles, one from each pool" / "Singles". */
export function teamFormatLabel(teamSize: number, assignment: TeamAssignment): string {
  const phrase = teamAssignmentPhrase(teamSize, assignment);
  return phrase ? `${teamSizeLabel(teamSize)}, ${phrase}` : teamSizeLabel(teamSize);
}

/** What the qualifying scores decide, by how teams form. */
export function qualificationPurpose(
  teamSize: number,
  assignment: TeamAssignment,
  handicapEnabled = false
): string {
  const base = !teamAssignmentApplies(teamSize) || assignment === 'random_flat'
    ? 'Scores set seeds'
    : assignment === 'manual'
      ? 'Scores set seeds and show while teams are built'
      : 'Scores set Pool A and Pool B, and seeds';
  return SHARED_QUALIFICATION_ENABLED && handicapEnabled
    ? `${base}. New players also get a suggested zone`
    : base;
}

/** Where everyone qualifies from, on an event with a shared qualifying distance. */
export function sharedDistanceLabel(distanceFt: number): string {
  return `Everyone putts from ${distanceFt} ft`;
}

/** "zones 21 / 27 / 33 ft", "20 ft", or "20 ft for everyone" when the league could have used zones. */
export function distanceLabel(values: Pick<EventSetupValues, 'putt_distance_ft' | 'handicap_enabled'>, ctx: EventSetupContext): string {
  if (values.handicap_enabled) return `zones ${zoneLadderLabel(ctx.zones)}`;
  const distance = Number(values.putt_distance_ft);
  if (!distance) return 'no distance set';
  return ctx.leagueHandicaps ? `${distance} ft for everyone` : `${distance} ft`;
}

/** An existing event's distance, from its own setting: its zone distances may differ from today's ladder. */
export function eventDistanceLabel(event: { handicap_enabled: boolean; putt_distance_ft: number }): string {
  return event.handicap_enabled ? 'By zone' : `${event.putt_distance_ft} ft`;
}

/** "no admin fee", "$1 per player to admin", "$1 per player + $5 to admin". */
export function adminFeeLabel(values: Pick<EventSetupValues, 'admin_fees' | 'admin_fee_per_player'>): string {
  const perPlayer = values.admin_fee_per_player ? `${formatMoney(values.admin_fee_per_player)} per player` : null;
  const perEvent = values.admin_fees ? formatMoney(values.admin_fees) : null;
  if (!perPlayer && !perEvent) return 'no admin fee';
  return `${[perPlayer, perEvent].filter(Boolean).join(' + ')} to admin`;
}

export interface SetupSummary {
  format: string;
  scoring: string;
  money: string;
}

/** One line per wizard step, for the review screen. */
export function setupSummary(values: EventSetupValues, ctx: EventSetupContext): SetupSummary {
  const format = [
    teamFormatLabel(values.team_size, values.team_assignment),
    values.qualification_round_enabled
      ? qualificationLabel(values.qualification_frame_count, qualificationDistance(values, ctx))
      : 'seeded by past averages',
  ];
  const scoring = [
    `${values.bracket_frame_count}-frame matches`,
    distanceLabel(values, ctx),
    bracketFormatPhrase(values),
  ];
  const money = values.entry_fee_per_player
    ? `${formatMoney(values.entry_fee_per_player)} entry · ${adminFeeLabel(values)}`
    : 'No entry fee';
  return { format: format.join(' · '), scoring: scoring.join(' · '), money };
}

/** What a tappable part of the event sentence edits. */
export type SetupEdit =
  | 'team_size'
  | 'team_assignment'
  | 'qualification'
  | 'qualification_distance'
  | 'bracket_frames'
  | 'bracket_format'
  | 'lanes'
  | 'distance'
  | 'location'
  | 'entry_fee'
  | 'admin_fees';

export type SentencePart = { text: string; edit?: SetupEdit };

/**
 * The whole event as plain sentences, with the changeable values marked. Settings
 * that don't apply (assignment for singles, frames without a qualification round) never
 * appear.
 */
export function describeEventSetup(
  values: EventSetupValues,
  ctx: EventSetupContext,
  location: string | null | undefined
): SentencePart[] {
  const parts: SentencePart[] = [{ text: teamSizeLabel(values.team_size), edit: 'team_size' }];
  const assignment = teamAssignmentPhrase(values.team_size, values.team_assignment);
  if (assignment) parts.push({ text: ', ' }, { text: assignment, edit: 'team_assignment' });
  parts.push({ text: ', seeded by ' });
  parts.push(values.qualification_round_enabled
    ? { text: `a ${values.qualification_frame_count}-frame qualification round`, edit: 'qualification' }
    : { text: 'past averages', edit: 'qualification' });
  if (setupFieldApplies('qualification_distance_ft', values)) {
    const distance = qualificationDistance(values, ctx);
    parts.push({ text: ' from ' }, { text: distance ? `${distance} ft` : 'no distance set', edit: 'qualification_distance' });
  }
  parts.push(
    { text: '. Bracket matches are ' },
    { text: `${values.bracket_frame_count} frames`, edit: 'bracket_frames' },
    { text: ', ' },
    { text: bracketFormatPhrase(values), edit: 'bracket_format' },
    { text: '. Played on ' },
    { text: `${values.lane_count} lane${values.lane_count === 1 ? '' : 's'}`, edit: 'lanes' },
  );
  parts.push({ text: ' from ' }, {
    text: values.handicap_enabled ? `each player's handicap zone (${zoneLadderLabel(ctx.zones)})` : distanceLabel(values, ctx),
    edit: 'distance',
  });
  parts.push({ text: ' at ' }, { text: location?.trim() ? location.trim() : 'no location set', edit: 'location' });
  if (values.entry_fee_per_player) {
    parts.push(
      { text: '. Entry is ' },
      { text: formatMoney(values.entry_fee_per_player), edit: 'entry_fee' },
      { text: ', ' },
      { text: adminFeeLabel(values), edit: 'admin_fees' },
      { text: '.' },
    );
  } else {
    parts.push({ text: '. ' }, { text: 'No entry fee', edit: 'entry_fee' }, { text: '.' });
  }
  return parts;
}

/** The parts of an existing event's format worth mentioning; disabled features are left out. */
export function eventFormatParts(event: {
  team_size: number;
  team_assignment: TeamAssignment;
  qualification_round_enabled: boolean;
  qualification_frame_count: number;
  qualification_distance_ft: number | null;
  handicap_enabled: boolean;
  bracket_frame_count: number | null;
  bracket_format: BracketFormat;
  double_grand_final: boolean;
  third_place_match: boolean;
  bonus_point_enabled: boolean;
}): string[] {
  const bracket = event.bracket_format === 'single_elimination'
    ? ['single elimination', ...(event.third_place_match ? ['third-place match'] : [])]
    : event.double_grand_final ? ['bracket reset'] : [];
  return [
    teamFormatLabel(event.team_size, event.team_assignment),
    ...(event.qualification_round_enabled ? [qualificationLabel(event.qualification_frame_count, event.handicap_enabled ? event.qualification_distance_ft : null)] : []),
    ...(event.bracket_frame_count ? [`${event.bracket_frame_count}-frame matches`] : []),
    ...bracket,
    ...(event.bonus_point_enabled ? ['bonus point for 3 of 3'] : []),
  ];
}

/**
 * A previous event's settings for a new one. Date, place, code, players and payouts are
 * not settings. Handicaps follow the template unless the league has since turned them off.
 * A one-distance night's qualifying distance is its event distance, so it isn't kept for a zone night.
 */
export function templateToSetupValues(event: EventSetupValues, ctx: EventSetupContext): EventSetupValues {
  return {
    lane_count: event.lane_count,
    putt_distance_ft: event.putt_distance_ft,
    qualification_round_enabled: event.qualification_round_enabled,
    qualification_frame_count: event.qualification_frame_count,
    qualification_distance_ft: event.handicap_enabled ? event.qualification_distance_ft : null,
    bracket_frame_count: event.bracket_frame_count,
    bracket_format: event.bracket_format,
    double_grand_final: event.double_grand_final,
    third_place_match: event.third_place_match,
    team_size: event.team_size,
    team_assignment: event.team_assignment,
    entry_fee_per_player: event.entry_fee_per_player,
    admin_fees: event.admin_fees,
    admin_fee_per_player: event.admin_fee_per_player,
    handicap_enabled: ctx.leagueHandicaps && event.handicap_enabled,
  };
}

/** The next `count` dates (from today, inclusive) falling on `weekday` (0 = Sunday). */
export function upcomingWeekdayDates(weekday: number, today: Date, count = 2): Date[] {
  const start = startOfDay(today);
  const first = addDays(start, (weekday - start.getDay() + 7) % 7);
  return Array.from({ length: count }, (_, index) => addDays(first, index * 7));
}

export interface CreateEventInput extends EventSetupValues {
  event_date: Date;
  location?: string | null;
  access_code: string;
}

/**
 * The POST /api/league/[leagueId] body. The handicap choice is always explicit, so a league
 * setting changed after the form loaded is refused rather than silently applied.
 */
export function toCreateEventBody(
  values: CreateEventInput,
  ctx: EventSetupContext,
  copyPlayersFromEventId?: string | null
) {
  const qualifyingDistance = qualificationDistance(values, ctx);
  return {
    event_date: formatForDatabase(values.event_date),
    location: values.location?.trim() ? values.location.trim() : null,
    lane_count: values.lane_count,
    // Unused on a zone night, but the API still needs a valid one, even if the hidden input was cleared.
    putt_distance_ft: isValidDistance(values.putt_distance_ft) ? values.putt_distance_ft : DEFAULT_EVENT_SETUP.putt_distance_ft,
    access_code: values.access_code,
    qualification_round_enabled: values.qualification_round_enabled,
    bracket_format: values.bracket_format,
    double_grand_final: values.bracket_format === 'double_elimination' && values.double_grand_final,
    third_place_match: values.bracket_format === 'single_elimination' && values.third_place_match,
    bracket_frame_count: values.bracket_frame_count,
    qualification_frame_count: values.qualification_frame_count,
    entry_fee_per_player: values.entry_fee_per_player ?? null,
    admin_fees: values.admin_fees ?? null,
    admin_fee_per_player: values.admin_fee_per_player ?? null,
    team_size: values.team_size,
    team_assignment: values.team_assignment,
    handicap_enabled: values.handicap_enabled,
    ...(qualifyingDistance === null ? {} : { qualification_distance_ft: qualifyingDistance }),
    ...(copyPlayersFromEventId ? { copy_players_from_event_id: copyPlayersFromEventId } : {}),
  };
}

const ACCESS_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A random 6-character code without look-alike characters (0/O, 1/I). */
export function generateAccessCode(length = 6): string {
  return Array.from({ length }, () => ACCESS_CODE_CHARS[Math.floor(Math.random() * ACCESS_CODE_CHARS.length)]).join('');
}
