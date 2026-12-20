import { z } from 'zod';
import type { SiteAdminPlayer } from './site-admin';

export type PlayerClaimStatus = 'pending' | 'approved' | 'rejected';

export interface MyPlayerClaim {
  id: string;
  status: PlayerClaimStatus;
  requestedAt: string;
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
  status: 'pending' | 'approved';
  requestedAt: string;
  decidedAt: string | null;
  player: SiteAdminPlayer;
  leagues: { leagueId: string; name: string; nights: number; lastNight: string }[];
}

export const playerClaimDecisionSchema = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('approve'), reason: z.enum(['confirmed_in_person', 'confirmed_by_contact']) }),
  z.strictObject({ decision: z.literal('reject'), reason: z.enum(['not_confirmed', 'wrong_player', 'already_linked']) }),
]);
export const playerLinkRemovalSchema = z.strictObject({
  reason: z.enum(['wrong_player', 'player_request', 'account_unavailable', 'security']),
});
export type PlayerClaimDecision = z.infer<typeof playerClaimDecisionSchema>;
export type PlayerLinkRemoval = z.infer<typeof playerLinkRemovalSchema>;
