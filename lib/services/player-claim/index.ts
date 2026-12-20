import 'server-only';
import { withTransaction } from '@/lib/db/tx';
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/errors';
import { isAnyLeagueAdmin } from '@/lib/repositories/league-repository.db';
import * as claims from '@/lib/repositories/player-claim-repository.db';
import { getPlayerNames } from '@/lib/repositories/player-repository.db';
import { authorizeAuthenticated } from '@/lib/services/auth';
import type { MyPlayerState } from '@/lib/types/player-claim';

async function claimAccount() {
  const { pg, user } = await authorizeAuthenticated();
  if (user.is_anonymous) throw new ForbiddenError();
  return { pg, userId: user.id };
}

export async function getSignInDestination() {
  const { pg, userId } = await claimAccount();
  const claim = await claims.findAccountClaim(pg, userId);
  if (claim?.status === 'approved' && !(await isAnyLeagueAdmin(pg, userId))) {
    return `/player/${claim.player.player_number}`;
  }
  return '/admin/leagues';
}

export async function getMyPlayerClaim() {
  const { pg, userId } = await claimAccount();
  return claims.findAccountClaim(pg, userId);
}

export async function getMyPlayerState(playerId?: string): Promise<MyPlayerState> {
  const { pg, userId } = await claimAccount();
  return claims.findMyPlayerState(pg, userId, playerId);
}

export async function claimPlayer(playerId: string): Promise<MyPlayerState> {
  const { pg, userId } = await claimAccount();
  return withTransaction(pg, async tx => {
    await claims.lockPlayerClaims(tx);
    const [player] = await getPlayerNames(tx, [playerId]);
    if (!player) throw new NotFoundError('Player not found.');
    const current = await claims.findAccountClaim(tx, userId);
    if (current) {
      if (current.player.id === player.player_id) return { claim: current, claimed: true };
      throw new ConflictError('Your account is already linked to another player. Unlink it first.');
    }
    if (await claims.isPlayerClaimed(tx, player.player_id)) {
      throw new ConflictError('This profile is already claimed.');
    }
    try {
      await claims.insertClaim(tx, userId, player.player_id);
    } catch (error) {
      // Accounts and players can be deleted without taking the claims lock.
      const cause = ((error as Error)?.cause ?? error) as { code?: string; constraint_name?: string };
      if (cause.code === '23503' && cause.constraint_name === 'player_claims_user_id_fkey') {
        throw new ConflictError('Your account is no longer available.');
      }
      if (cause.code === '23503' && cause.constraint_name === 'player_claims_player_id_fkey') {
        throw new NotFoundError('Player not found.');
      }
      throw error;
    }
    return { claim: await claims.findAccountClaim(tx, userId), claimed: true };
  });
}

export async function unlinkPlayer(claimId: string): Promise<MyPlayerState> {
  const { pg, userId } = await claimAccount();
  return withTransaction(pg, async tx => {
    await claims.lockPlayerClaims(tx);
    if (!await claims.deleteAccountClaim(tx, userId, claimId)) {
      throw new ConflictError('Your link to this player has changed.');
    }
    return { claim: null, claimed: false };
  });
}
