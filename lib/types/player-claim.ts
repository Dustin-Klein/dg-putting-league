import { z } from 'zod';
import type { SiteAdminPlayer } from './site-admin';

export interface MyPlayerClaim {
  id: string;
  claimedAt: string;
  player: { id: string; player_number: number; full_name: string };
}

export interface MyPlayerReport {
  id: string;
  status: 'open' | 'dismissed';
  player: MyPlayerClaim['player'];
}

/** An account has a claim or a report, never both. */
export interface MyPlayerState {
  claim: MyPlayerClaim | null;
  /** Whether any account holds the player asked about; null when none was given. */
  claimed: boolean | null;
  report: MyPlayerReport | null;
}

export const playerReportSchema = z.strictObject({
  playerId: z.uuid(),
  note: z.string().trim().min(1).max(500)
    // Postgres text cannot store NUL.
    .refine(note => !note.includes('\0')),
});
export type PlayerReportInput = z.infer<typeof playerReportSchema>;

export interface SiteClaimAccount {
  userId: string;
  email: string | null;
  accountAvailable: boolean;
  /** Whether the account's email is the one on file for the player. A hint, not proof. */
  emailMatch: 'match' | 'mismatch' | 'none_on_file';
}

export interface SitePlayerClaim extends SiteClaimAccount {
  id: string;
  claimedAt: string;
  player: SiteAdminPlayer;
}

export interface SitePlayerReport {
  id: string;
  note: string;
  reportedAt: string;
  reporter: SiteClaimAccount;
  /** The player's current link, which the report disputes. */
  claim: SitePlayerClaim;
}

export const playerLinkRemovalSchema = z.strictObject({
  reason: z.enum(['wrong_player', 'player_request', 'account_unavailable', 'security']),
});
export type PlayerLinkRemoval = z.infer<typeof playerLinkRemovalSchema>;

export const siteReportDecisionSchema = z.discriminatedUnion('decision', [
  z.strictObject({
    decision: z.literal('move'),
    claimId: z.uuid(),
    reason: z.enum(['confirmed_in_person', 'confirmed_by_contact', 'evidence']),
  }),
  z.strictObject({
    decision: z.literal('dismiss'),
    claimId: z.uuid(),
    reason: z.enum(['not_confirmed', 'holder_confirmed', 'misuse']),
  }),
]);
export type SiteReportDecision = z.infer<typeof siteReportDecisionSchema>;
