import type { RestoreConflict } from '@/lib/types/deletion-copy';
import type { PlayerLinkRemoval, SiteClaimAccount, SitePlayerClaim, SiteReportDecision } from '@/lib/types/player-claim';
import type {
  SiteAdminAuditEntry,
  SiteAdminChange,
  SiteAdminCorrection,
  SiteAdminPlayer,
  SiteAdminReason,
} from '@/lib/types/site-admin';

export class SiteAdminApiError extends Error {
  constructor(
    /** HTTP status, or 0 when the response was not from a site admin API route. */
    readonly status: number,
    message: string,
    /** What stops a restore, on a 409 that reports it. */
    readonly details?: RestoreConflict[]
  ) {
    super(message);
    this.name = 'SiteAdminApiError';
  }
}

export const SESSION_ENDED_MESSAGE = 'Your session has ended. Sign in again.';

/** JSON fetch that never caches and surfaces the route's `{ error }` message. */
export async function siteAdminFetch<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const response = await fetch(url, {
    ...rest,
    cache: 'no-store',
    // The proxy redirects signed-out requests to the sign-in page; never follow it as if it were the API.
    redirect: 'manual',
    headers: json === undefined ? rest.headers : { 'Content-Type': 'application/json' },
    body: json === undefined ? rest.body : JSON.stringify(json),
  });
  if (
    response.type === 'opaqueredirect' ||
    response.redirected ||
    response.status === 0 ||
    (response.status >= 300 && response.status < 400)
  ) {
    throw new SiteAdminApiError(401, SESSION_ENDED_MESSAGE);
  }
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  const body = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : null;
  if (response.status === 401) throw new SiteAdminApiError(401, SESSION_ENDED_MESSAGE);
  if (!response.ok) {
    const message = typeof body?.error === 'string' && body.error ? body.error : 'Request failed. Try again.';
    throw new SiteAdminApiError(
      response.status,
      message,
      Array.isArray(body?.details) ? (body.details as RestoreConflict[]) : undefined
    );
  }
  if (!body) throw new SiteAdminApiError(0, 'Unexpected response from the server. Try again.');
  return body as T;
}

/** 401/403 may mean the session ended or lost its role or MFA level, so the console rechecks access. 404 is a missing record. */
export function isAccessFailure(error: unknown): boolean {
  return error instanceof SiteAdminApiError && (error.status === 401 || error.status === 403);
}

export interface CorrectionDraft {
  full_name: string;
  nickname: string;
}

/**
 * The values to submit for a correction. An untouched field is sent back exactly as loaded
 * (legacy whitespace, `''` vs `null` nickname), so only edited fields are trimmed and validated.
 */
export function correctionValues(player: Pick<SiteAdminPlayer, 'full_name' | 'nickname'>, draft: CorrectionDraft) {
  const fullNameEdited = draft.full_name !== player.full_name;
  const nicknameEdited = draft.nickname !== (player.nickname ?? '');
  const full_name = fullNameEdited ? draft.full_name.trim() : player.full_name;
  const nickname = nicknameEdited ? draft.nickname.trim() || null : player.nickname;
  const fullNameChanged = full_name !== player.full_name;
  const nicknameChanged = nickname !== player.nickname;
  return {
    full_name,
    nickname,
    fullNameChanged,
    nicknameChanged,
    fullNameError: fullNameChanged ? nameError(full_name, 120, 'Full name', true) : null,
    nicknameError: nicknameChanged && nickname !== null ? nameError(nickname, 80, 'Nickname', false) : null,
  };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Something went wrong. Try again.';
}

export const ACCESS_REASONS: { value: SiteAdminChange['reason']; label: string }[] = [
  { value: 'onboarding', label: 'Onboarding' },
  { value: 'offboarding', label: 'Offboarding' },
  { value: 'security', label: 'Security' },
  { value: 'coverage', label: 'Coverage' },
];

export const CORRECTION_REASONS: { value: SiteAdminCorrection['reason']; label: string }[] = [
  { value: 'typo', label: 'Typo' },
  { value: 'player_request', label: 'Player request' },
  { value: 'duplicate_name', label: 'Duplicate name' },
];

export const OVERSIGHT_REASONS: { value: SiteAdminReason; label: string }[] = [
  { value: 'organizer_request', label: 'Organizer request' },
  { value: 'correction', label: 'Correction' },
  { value: 'cleanup', label: 'Cleanup' },
  { value: 'security', label: 'Security' },
  { value: 'coverage', label: 'Coverage' },
];

export const LINK_REMOVAL_REASONS: { value: PlayerLinkRemoval['reason']; label: string }[] = [
  { value: 'wrong_player', label: 'Wrong player' },
  { value: 'player_request', label: 'Player request' },
  { value: 'account_unavailable', label: 'Account unavailable' },
  { value: 'security', label: 'Security' },
];

export const REPORT_MOVE_REASONS: { value: Extract<SiteReportDecision, { decision: 'move' }>['reason']; label: string }[] = [
  { value: 'confirmed_in_person', label: 'Confirmed in person' },
  { value: 'confirmed_by_contact', label: 'Confirmed through a trusted contact' },
  { value: 'evidence', label: 'Other evidence' },
];

export const REPORT_DISMISS_REASONS: { value: Extract<SiteReportDecision, { decision: 'dismiss' }>['reason']; label: string }[] = [
  { value: 'not_confirmed', label: 'Not confirmed' },
  { value: 'holder_confirmed', label: 'Linked account confirmed' },
  { value: 'misuse', label: 'Misuse' },
];

export const REASON_LABELS: Record<SiteAdminAuditEntry['reason'], string> = Object.fromEntries(
  [
    ...ACCESS_REASONS,
    ...CORRECTION_REASONS,
    ...OVERSIGHT_REASONS,
    ...LINK_REMOVAL_REASONS,
    ...REPORT_MOVE_REASONS,
    ...REPORT_DISMISS_REASONS,
    { value: 'moved', label: 'Moved to the reporter' },
  ].map((r) => [r.value, r.label])
) as Record<SiteAdminAuditEntry['reason'], string>;

type AccountName = Pick<SiteClaimAccount, 'email' | 'userId'>;
export const accountEmail = ({ email }: Pick<AccountName, 'email'>) => email?.trim() || null;
/** Names the account on its own; the ID tells accounts without an email apart. */
export const accountLabel = (account: AccountName) => accountEmail(account) ?? `No email (${account.userId})`;
export const playerLabel = ({ player }: Pick<SitePlayerClaim, 'player'>) => `#${player.player_number} ${player.full_name}`;

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mirrors the server rules for display names: trimmed, nonempty, no @ or control characters. */
export function nameError(value: string, max: number, label: string, required: boolean): string | null {
  const trimmed = value.trim();
  if (!trimmed) return required ? `${label} is required.` : null;
  if (trimmed.length > max) return `${label} must be ${max} characters or fewer.`;
  if (/[@\u0000-\u001f\u007f-\u009f]/.test(trimmed)) return `${label} can't contain @ or control characters.`;
  return null;
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export const SELECT_CLASS =
  'h-11 w-full rounded-lg border-[1.5px] border-input bg-control px-3 text-base text-foreground focus-visible:border-foreground focus-visible:ring-[3px] focus-visible:ring-ring/30 focus-visible:outline-hidden aria-invalid:border-destructive disabled:cursor-not-allowed disabled:opacity-50 md:pointer-fine:text-[15px]';
