import { BadRequestError } from '@/lib/errors/custom-errors';
import type { TeamAssignment } from '@/lib/types/event';
import type { TeamMemberPairing, TeamPairing } from '@/lib/types/team';

export type { TeamMemberPairing, TeamPairing };

/**
 * The two independent axes of how an event forms bracket entrants (plan 07, Decision 1).
 */
export interface TeamFormat {
  teamSize: number;
  teamAssignment: TeamAssignment;
}

/** What building a team needs to know about a player. */
export interface TeamEntrant {
  eventPlayerId: string;
  playerName: string;
  pfaScore: number;
  qualificationRank?: number;
}

/**
 * Pools are an input to the random doubles draw only; every other format leaves
 * event_players.pool NULL.
 */
export function usesPools(format: TeamFormat): boolean {
  return format.teamSize === 2 && format.teamAssignment === 'random_pairing';
}

/** The players can't be split into full teams, whatever the draw. */
export class UnevenDrawError extends BadRequestError {}

export function assertEqualPools(poolA: number, poolB: number): void {
  if (poolA !== poolB) {
    throw new UnevenDrawError(
      `Pool A has ${poolA} paid player${poolA === 1 ? '' : 's'} and Pool B has ${poolB}. Add or remove a player so the pools match.`
    );
  }
}

/**
 * Formats no draw can produce. random_pairing is the pool draw, which only
 * exists for doubles (and is one team per player at size 1).
 */
export function teamFormatError(format: TeamFormat): string | null {
  if (format.teamAssignment === 'random_pairing' && format.teamSize > 2) {
    return 'Random pairing draws doubles from Pool A and Pool B; use a flat random draw for teams of 3 or more';
  }
  return null;
}

/**
 * Null when `playerCount` splits evenly into teams of `teamSize`, otherwise a
 * message naming how many players to add or remove.
 */
export function teamSizeShortfallMessage(playerCount: number, teamSize: number): string | null {
  const over = playerCount % teamSize;
  if (over === 0) return null;
  const under = teamSize - over;
  const players = (n: number) => `${n} player${n === 1 ? '' : 's'}`;
  return `${players(playerCount)} can't be split into teams of ${teamSize}: add ${players(under)} or remove ${players(over)}`;
}

/**
 * A team from its members in slot order. Seed is assigned by `seedTeams`.
 */
export function buildTeamPairing(members: readonly TeamEntrant[]): TeamPairing {
  return {
    seed: 0,
    poolCombo: members.map((member) => member.playerName).join(' & '),
    combinedScore: members.reduce((sum, member) => sum + member.pfaScore, 0),
    members: members.map((member, index) => ({ eventPlayerId: member.eventPlayerId, slot: index + 1 })),
  };
}

/**
 * Qualification ranks are unique and teams never share a member, so the best
 * member always resolves a tie. Past-average draws keep their input order on ties.
 */
export function seedTeams(teams: TeamPairing[], entrants: readonly TeamEntrant[]): TeamPairing[] {
  const ranks = new Map(entrants.map((player) => [player.eventPlayerId, player.qualificationRank]));
  const bestRank = (team: TeamPairing) =>
    Math.min(...team.members.map((member) => ranks.get(member.eventPlayerId) ?? Number.MAX_SAFE_INTEGER));
  teams.sort((a, b) => b.combinedScore - a.combinedScore || bestRank(a) - bestRank(b));
  teams.forEach((team, index) => {
    team.seed = index + 1;
  });
  return teams;
}
