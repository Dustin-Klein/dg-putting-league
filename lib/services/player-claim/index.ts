import 'server-only';
import { withTransaction } from '@/lib/db/tx';
import { ConflictError, ForbiddenError, InternalError, NotFoundError } from '@/lib/errors';
import { isAnyLeagueAdmin } from '@/lib/repositories/league-repository.db';
import * as claims from '@/lib/repositories/player-claim-repository.db';
import { getPlayerNames } from '@/lib/repositories/player-repository.db';
import { authorizeAuthenticated } from '@/lib/services/auth';
import type { MyPlayerState, PlayerReportInput } from '@/lib/types/player-claim';

async function claimAccount() {
  const { pg, user } = await authorizeAuthenticated();
  if (user.is_anonymous) throw new ForbiddenError();
  return { pg, userId: user.id };
}

export async function getSignInDestination() {
  const { pg, userId } = await claimAccount();
  const claim = await claims.findAccountClaim(pg, userId);
  if (claim && !(await isAnyLeagueAdmin(pg, userId))) {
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

function databaseError(error: unknown) {
  return ((error as Error)?.cause ?? error) as { code?: string; constraint_name?: string } | undefined;
}

/** Accounts and players can be deleted without taking the claims lock. */
function deletedMeanwhile(error: unknown) {
  const { code, constraint_name = '' } = databaseError(error) ?? {};
  if (code !== '23503') return undefined;
  if (['player_claims_user_id_fkey', 'player_claim_reports_reporter_id_fkey'].includes(constraint_name)) {
    return new ConflictError('Your account is no longer available.');
  }
  if (['player_claims_player_id_fkey', 'player_claim_reports_player_id_fkey'].includes(constraint_name)) {
    return new NotFoundError('Player not found.');
  }
  return undefined;
}

export async function claimPlayer(playerId: string): Promise<MyPlayerState> {
  const { pg, userId } = await claimAccount();
  return withTransaction(pg, async tx => {
    await claims.lockPlayerClaims(tx);
    const [player] = await getPlayerNames(tx, [playerId]);
    if (!player) throw new NotFoundError('Player not found.');
    const state = await claims.findMyPlayerState(tx, userId, player.player_id);
    if (state.claim) {
      if (state.claim.player.id === player.player_id) return state;
      throw new ConflictError('Your account is already linked to another player. Unlink it first.');
    }
    if (state.claimed) throw new ConflictError('This profile is already claimed.');
    try {
      await claims.insertClaim(tx, userId, player.player_id);
    } catch (error) {
      throw deletedMeanwhile(error) ?? error;
    }
    // Only after the insert: holding the report while waiting for the account row
    // deadlocks with account deletion.
    await claims.deleteAccountReport(tx, userId);
    return claims.findMyPlayerState(tx, userId, player.player_id);
  });
}

export async function reportPlayer({ playerId, note }: PlayerReportInput): Promise<MyPlayerState> {
  const { pg, userId } = await claimAccount();
  return withTransaction(pg, async tx => {
    await claims.lockPlayerClaims(tx);
    const [player] = await getPlayerNames(tx, [playerId]);
    if (!player) throw new NotFoundError('Player not found.');
    const state = await claims.findMyPlayerState(tx, userId, player.player_id);
    if (state.claim) {
      throw new ConflictError(state.claim.player.id === player.player_id
        ? 'Your account is already linked to this player.'
        : 'Your account is already linked to another player. Unlink it first.');
    }
    if (!state.claimed) throw new ConflictError('This profile is no longer claimed.');
    if (state.report?.status === 'open' && state.report.player.id === player.player_id) return state;
    try {
      await claims.upsertReport(tx, userId, player.player_id, note);
    } catch (error) {
      // The original error carries the note in its message and cause, and errors are logged.
      throw deletedMeanwhile(error)
        ?? new InternalError(`Could not save a player report (${databaseError(error)?.code ?? 'unknown'}).`);
    }
    return claims.findMyPlayerState(tx, userId, player.player_id);
  });
}

export async function unlinkPlayer(claimId: string): Promise<MyPlayerState> {
  const { pg, userId } = await claimAccount();
  return withTransaction(pg, async tx => {
    await claims.lockPlayerClaims(tx);
    if (!await claims.deleteAccountClaim(tx, userId, claimId)) {
      throw new ConflictError('Your link to this player has changed.');
    }
    return { claim: null, claimed: false, report: null };
  });
}
