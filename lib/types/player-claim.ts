export type PlayerClaimStatus = 'pending' | 'approved' | 'rejected';

export interface MyPlayerClaim {
  id: string;
  status: PlayerClaimStatus;
  requestedAt: string;
  player: { id: string; player_number: number; full_name: string };
}
