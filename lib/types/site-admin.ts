import type { PlayerLinkRemoval, SiteReportDecision } from './player-claim';
import { ACCESS_CODE_MIN_LENGTH, normalizeAccessCode } from '@/lib/utils/access-code';
import { z } from 'zod';
import type { EventLinkType, EventStatus } from './event';
import { singleLineTextSchema } from './league';

export interface SiteAdminAccess {
  isSiteAdmin: boolean;
  aal2: boolean;
}

export interface SiteAdminPlayer {
  id: string;
  player_number: number;
  full_name: string;
  nickname: string | null;
}

export const siteAdminChangeSchema = z.strictObject({
  action: z.enum(['grant', 'revoke']),
  userId: z.uuid().toLowerCase(),
  reason: z.enum(['onboarding', 'offboarding', 'security', 'coverage']),
});
export type SiteAdminChange = z.infer<typeof siteAdminChangeSchema>;

const displayName = z.string().trim().min(1).regex(/^[^@\p{Cc}]+$/u);
export const siteAdminCorrectionSchema = z.strictObject({
  playerId: z.uuid(),
  // Preserve the exact original strings, including whitespace on legacy records.
  expected: z.strictObject({ full_name: z.string(), nickname: z.string().nullable() }),
  full_name: z.string(),
  nickname: z.string().nullable(),
  reason: z.enum(['typo', 'player_request', 'duplicate_name']),
}).transform((input, ctx) => {
  // A correction to one field must preserve legacy values in the other.
  for (const field of ['full_name', 'nickname'] as const) {
    if (input[field] === input.expected[field] || input[field] === null) continue;
    const parsed = displayName.max(field === 'full_name' ? 120 : 80).safeParse(input[field]);
    if (!parsed.success) {
      ctx.addIssue({ code: 'custom', path: [field], message: 'Invalid display name' });
      return z.NEVER;
    }
    input[field] = parsed.data;
  }
  return input;
});
export type SiteAdminCorrection = z.infer<typeof siteAdminCorrectionSchema>;

export interface SiteLeagueAdmin {
  userId: string;
  email: string | null;
  role: 'owner' | 'admin';
}

/** Complimentary coverage. `through` is the last covered event date, null for no end date. */
export interface SiteLeagueCoverage {
  through: string | null;
}

export interface SiteLeagueRow {
  historyVerified: boolean;
  id: string;
  name: string;
  city: string | null;
  createdAt: string;
  owner: SiteLeagueAdmin | null;
  admins: SiteLeagueAdmin[];
  eventCount: number;
  activeEventCount: number;
  liveEventId: string | null;
  nextEventDate: string | null;
  lastEventDate: string | null;
  /** The owner has a live subscription, even one set to cancel. Warns before a transfer. */
  subscribed: boolean;
}

/** One account that owns at least one league. */
export interface SiteOwnerRow {
  userId: string;
  email: string | null;
  coverage: SiteLeagueCoverage | null;
  /** Has a live subscription, even one set to cancel. Says nothing about which nights it covers. */
  subscribed: boolean;
  /** Unreleased nights across all coverage types, not capped at the free limit. */
  nightsUsed: number;
  leagues: Pick<SiteLeagueRow, 'id' | 'name' | 'city'>[];
}

export interface SiteOwnerList {
  /** Whether new nights are limited and counted right now. */
  limitsOn: boolean;
  owners: SiteOwnerRow[];
}

export interface SiteEventRow {
  id: string;
  leagueId: string;
  leagueName: string;
  eventDate: string;
  location: string | null;
  status: EventStatus;
  linkType: EventLinkType | null;
  parentEventId: string | null;
  playerCount: number;
  matchCount: number;
  completedMatchCount: number;
}

/** The newest copy of one deleted event or league. `restored` means the item exists again. */
export interface DeletedItem {
  id: number;
  kind: 'event' | 'league';
  targetId: string;
  label: string;
  deletedAt: string;
  /** Current account email, null when the account is gone. */
  deletedBy: string | null;
  restored: boolean;
}

const reason = z.enum(['organizer_request', 'correction', 'cleanup', 'security', 'coverage']);
export const siteLeagueVerificationSchema = z.strictObject({ historyVerified: z.boolean(), reason });
export type SiteLeagueVerification = z.infer<typeof siteLeagueVerificationSchema>;
export type SiteAdminReason = z.infer<typeof reason>;

const email = z.string().trim().toLowerCase().pipe(z.email());
const date = z.iso.date().refine(value => !value.startsWith('0000-'));
// Validate without normalizing the typed confirmation, including legacy padding.
const confirmName = z.string().refine(value => value.trim().length > 0);
export const siteLeagueUpdateSchema = z.strictObject({
  // parseLeagueName validates the name so the caller gets its specific message.
  name: z.string().optional(),
  city: singleLineTextSchema.max(100).nullable().optional(),
  // Compare the stored values verbatim so an operator can repair a legacy name.
  expected: z.strictObject({ name: z.string(), city: z.string().nullable() }),
  reason,
});
export const siteOwnerCoverageSchema = z.strictObject({
  coverage: z.strictObject({ through: date.nullable() }).nullable(),
  reason,
});
export const siteOwnerTransferSchema = z.strictObject({ email, confirmName, reason });
export const siteAdminAddSchema = z.strictObject({ email, reason });
export const siteAdminRemoveSchema = z.strictObject({ reason });
export const siteLeagueDeleteSchema = z.strictObject({ confirmName, reason });
export const siteEventDeleteSchema = z.strictObject({ confirmDate: date, reason });
export const siteEventUpdateSchema = z.strictObject({
  event_date: date.optional(),
  location: singleLineTextSchema.nullable().optional(),
  expected: z.strictObject({ event_date: date, location: z.string().nullable() }),
  reason,
});
export const siteEventFiltersSchema = z.strictObject({
  status: z.enum(['created', 'pre-bracket', 'bracket', 'completed']).optional(),
  leagueId: z.uuid().toLowerCase().optional(),
  from: date.optional(),
  to: date.optional(),
}).refine(({ from, to }) => !from || !to || from <= to);

export type SiteLeagueUpdate = z.infer<typeof siteLeagueUpdateSchema>;
export type SiteOwnerCoverageUpdate = z.infer<typeof siteOwnerCoverageSchema>;
export type SiteOwnerTransfer = z.infer<typeof siteOwnerTransferSchema>;
export type SiteAdminAdd = z.infer<typeof siteAdminAddSchema>;
export type SiteLeagueDelete = z.infer<typeof siteLeagueDeleteSchema>;
export type SiteEventDelete = z.infer<typeof siteEventDeleteSchema>;
export type SiteEventUpdate = z.infer<typeof siteEventUpdateSchema>;
export type SiteEventFilters = z.infer<typeof siteEventFiltersSchema>;

export interface SiteAdminAuditEntry {
  id: string;
  createdAt: string;
  actorId: string | null;
  /** Current account email, null for bootstrap or a missing account. */
  actorEmail: string | null;
  targetId: string;
  targetLabel: string | null;
  /** Affected account for league changes, player links and player reports. */
  subjectId: string | null;
  /** Current email for targetId on bootstrap, grant and revoke, otherwise for subjectId.
   * Null when there is no corresponding account or email. */
  subjectEmail: string | null;
  action: 'bootstrap' | SiteAdminChange['action'] | 'correct_player'
    | 'remove_player_link' | 'assign_player_link' | 'dismiss_player_report'
    | 'verify_league_history' | 'unverify_league_history'
    | 'set_owner_coverage' | 'remove_owner_coverage'
    | 'update_league' | 'transfer_league_owner' | 'add_league_admin' | 'remove_league_admin'
    | 'delete_league' | 'update_event' | 'delete_event' | 'restore_event' | 'restore_league';
  reason: SiteAdminChange['reason'] | SiteAdminCorrection['reason'] | SiteAdminReason
    | PlayerLinkRemoval['reason'] | 'moved' | SiteReportDecision['reason'];
  changedFields: ('full_name' | 'nickname' | 'name' | 'city' | 'owner' | 'admins' | 'event_date' | 'location' | 'history_verified' | 'access_code' | 'coverage')[];
}

export interface SiteAdminDashboard {
  userId: string;
  admins: { userId: string; grantedAt: string }[];
  audit: SiteAdminAuditEntry[];
  /** Open reports on players that are claimed right now. */
  openPlayerReports: number;
}

export const siteRestoreSchema = z.strictObject({
  reason,
  leagueName: z.string().optional(),
  accessCodes: z.record(z.uuid().toLowerCase(),
    z.string().transform(normalizeAccessCode).pipe(z.string().min(ACCESS_CODE_MIN_LENGTH).max(50))).optional(),
});
export type SiteRestore = z.infer<typeof siteRestoreSchema>;
