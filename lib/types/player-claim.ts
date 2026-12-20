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

export interface SitePlayerClaim {
  id: string;
  userId: string;
  email: string | null;
  accountAvailable: boolean;
  claimedAt: string;
  player: SiteAdminPlayer;
}

export const playerLinkRemovalSchema = z.strictObject({
  reason: z.enum(['wrong_player', 'player_request', 'account_unavailable', 'security']),
});
export type PlayerLinkRemoval = z.infer<typeof playerLinkRemovalSchema>;
