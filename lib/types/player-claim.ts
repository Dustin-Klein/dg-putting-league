import { z } from 'zod';
import type { SiteAdminPlayer } from './site-admin';

export interface MyPlayerClaim {
  id: string;
  claimedAt: string;
  player: { id: string; player_number: number; full_name: string };
}

export interface MyPlayerState {
  claim: MyPlayerClaim | null;
  /** Whether any account holds the player asked about; null when none was given. */
  claimed: boolean | null;
}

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
