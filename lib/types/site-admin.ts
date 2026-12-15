import { z } from 'zod';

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

export interface SiteAdminAuditEntry {
  id: string;
  createdAt: string;
  actorId: string | null;
  targetId: string;
  action: 'bootstrap' | SiteAdminChange['action'] | 'correct_player';
  reason: SiteAdminChange['reason'] | SiteAdminCorrection['reason'];
  changedFields: ('full_name' | 'nickname')[];
}

export interface SiteAdminDashboard {
  userId: string;
  admins: { userId: string; grantedAt: string }[];
  audit: SiteAdminAuditEntry[];
}
