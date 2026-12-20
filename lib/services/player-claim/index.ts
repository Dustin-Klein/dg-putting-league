import 'server-only';
import { withTransaction } from '@/lib/db/tx';
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/errors';
import { isAnyLeagueAdmin } from '@/lib/repositories/league-repository.db';
import * as claims from '@/lib/repositories/player-claim-repository.db';
import { getPlayerNames } from '@/lib/repositories/player-repository.db';
import { authorizeAuthenticated } from '@/lib/services/auth';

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

export async function requestPlayerClaim(playerId: string) {
  const { pg, userId } = await claimAccount();
  return withTransaction(pg, async tx => {
    const [player] = await getPlayerNames(tx, [playerId]);
    if (!player) throw new NotFoundError('Player not found.');
    await claims.deleteRejectedClaim(tx, userId);
    await claims.insertPendingClaim(tx, userId, player.player_id);
    const claim = await claims.findAccountClaim(tx, userId);
    if (claim?.status !== 'pending' || claim.player.id !== player.player_id) {
      throw new ConflictError('Your player request has changed. Check your profile and try again.');
    }
    return claim;
  });
}

export async function cancelPlayerClaim(claimId: string) {
  const { pg, userId } = await claimAccount();
  if (!await claims.deletePendingClaim(pg, userId, claimId)) {
    throw new ConflictError('This request is no longer pending.');
  }
}
