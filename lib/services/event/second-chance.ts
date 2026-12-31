import 'server-only';
import { authorizeEventAdmin, authorizeEventView } from '@/lib/services/auth';
import { isSecondChanceSignupPubliclyVisible } from '@/lib/services/auth/visibility';
import { computePfaScores } from '@/lib/services/event-player';
import { refreshEntrySnapshots } from '@/lib/services/handicap/snapshot';
import { lockEvents, withTransaction, type Executor } from '@/lib/db/tx';
import * as eventDb from '@/lib/repositories/event-repository.db';
import * as eventPlayerDb from '@/lib/repositories/event-player-repository.db';
import * as eventPlacementDb from '@/lib/repositories/event-placement-repository.db';
import * as bracketDb from '@/lib/repositories/bracket-repository.db';
import * as declineDb from '@/lib/repositories/second-chance-decline-repository.db';
import * as teamDb from '@/lib/repositories/team-repository.db';
import * as playerDb from '@/lib/repositories/player-repository.db';
import * as handicapDb from '@/lib/repositories/handicap-repository.db';
import { stageFormat } from '@/lib/brackets/format';
import { decidedMatchesOf, playedFormat, type PlacementOpponent } from '@/lib/brackets/placements';
import { eliminatedTeamIds } from '@/lib/brackets/elimination';
import { BadRequestError, NotFoundError } from '@/lib/errors';
import { logger } from '@/lib/utils/logger';
import type { EventStatus, SecondChanceAdminSignup, SecondChancePlayer, SecondChanceRoster, SecondChanceSignup, SecondChanceSummary } from '@/lib/types/event';
import { selectSecondChancePlayers } from './linked-events';

/**
 * Players eligible for `parent`'s second chance right now: everyone knocked out of its
 * bracket so far (once completed, everyone but the winners). Hold the parent's event lock for a stable answer.
 */
export async function eligibleSecondChancePlayerIds(
  ex: Executor,
  parent: { id: string; status: EventStatus }
): Promise<string[]> {
  if (parent.status === 'completed') {
    return selectSecondChancePlayers(await eventPlacementDb.getPlacedPlayers(ex, parent.id));
  }
  if (parent.status !== 'bracket') return [];

  const [context, participants, config] = await Promise.all([
    bracketDb.getBracketResetContext(ex, parent.id),
    bracketDb.getParticipantsForEvent(ex, parent.id),
    eventDb.getEventBracketConfig(ex, parent.id),
  ]);
  if (!context || !config) return [];
  const decided = decidedMatchesOf({
    groups: context.groups,
    rounds: context.rounds,
    matches: context.matches.map((match) => ({
      id: match.id,
      round_id: match.round_id,
      status: match.status,
      opponent1: match.opponent1 as PlacementOpponent | null,
      opponent2: match.opponent2 as PlacementOpponent | null,
    })),
    participants,
  });
  const format = playedFormat(stageFormat(context.stage.type), context.matches);
  const teamIds = eliminatedTeamIds(format, config.double_grand_final, decided);
  return teamDb.getPlayerIdsOfTeams(ex, parent.id, [...teamIds]);
}

/** The main event's second-chance state, for its admin page. */
export async function getSecondChanceSummary(parentEventId: string): Promise<SecondChanceSummary> {
  const { pg } = await authorizeEventAdmin(parentEventId);
  const link = await eventDb.getEventLink(pg, parentEventId);
  if (!link) throw new NotFoundError('Event not found');
  if (link.parent_event_id !== null) {
    return { status: link.status, eliminated_count: 0, child: null, can_create: false, zones_available: false };
  }

  const [child, eligible, event, handicap] = await Promise.all([
    eventDb.getSecondChanceChild(pg, parentEventId),
    eligibleSecondChancePlayerIds(pg, link),
    eventDb.getEventById(pg, parentEventId),
    handicapDb.getLeagueHandicapSettings(pg, link.league_id),
  ]);
  return {
    status: link.status,
    eliminated_count: eligible.length,
    child,
    can_create: child === null && (link.status === 'bracket' || link.status === 'completed'),
    zones_available: event?.handicap_enabled === true || handicap?.settings.enabled === true,
  };
}

async function requireSecondChanceLink(ex: Executor, eventId: string) {
  const link = await eventDb.getEventLink(ex, eventId);
  if (!link) throw new NotFoundError('Event not found');
  if (link.link_type !== 'second_chance' || link.parent_event_id === null) {
    throw new BadRequestError('This is not a second-chance event');
  }
  return { ...link, parent_event_id: link.parent_event_id };
}

async function withNames(ex: Executor, playerIds: string[]): Promise<SecondChancePlayer[]> {
  const names = await playerDb.getPlayerNames(ex, playerIds);
  return names.sort((a, b) => a.full_name.localeCompare(b.full_name));
}

async function unenteredPlayers(ex: Executor, eventId: string, eligible: string[], entered: string[]) {
  const [substituted, declines] = await Promise.all([
    teamDb.getSubstitutedOutPlayerIds(ex, eventId),
    declineDb.getDeclinedPlayerIds(ex, eventId),
  ]);
  const excluded = new Set([...entered, ...substituted]);
  const declined = new Set(declines);
  const available = eligible.filter(id => !excluded.has(id));
  return {
    pending: available.filter(id => !declined.has(id)),
    declined: available.filter(id => declined.has(id)),
  };
}

export async function getSecondChanceSignup(parentEventId: string): Promise<SecondChanceSignup | null> {
  const { pg } = await authorizeEventView(parentEventId, 'bracket');
  const signup = await readSecondChanceSignup(pg, parentEventId);
  if (!signup) return null;
  return {
    pending: signup.pending,
    signed_up: signup.signed_up,
    other_signups: signup.other_signups,
    knocked_out: signup.knocked_out,
    entry_fee: signup.entry_fee,
  };
}

export async function getSecondChanceAdminSignup(parentEventId: string): Promise<SecondChanceAdminSignup | null> {
  const { pg } = await authorizeEventAdmin(parentEventId);
  return readSecondChanceSignup(pg, parentEventId);
}

async function readSecondChanceSignup(pg: Executor, parentEventId: string): Promise<SecondChanceAdminSignup | null> {
  const parent = await eventDb.getEventLink(pg, parentEventId);
  if (!parent) throw new NotFoundError('Event not found');
  if (parent.parent_event_id !== null) return null;

  const child = await eventDb.getSecondChanceChild(pg, parent.id);
  if (!child || !isSecondChanceSignupPubliclyVisible(parent.status, child.status)) return null;

  const [event, subbedOut, eligible, mainIds] = await Promise.all([
    eventDb.getEventWithPlayers(pg, child.id),
    teamDb.listSubbedOutEventPlayerIds(pg, child.id),
    eligibleSecondChancePlayerIds(pg, parent),
    playerDb.getPlayerIdsInEvent(pg, parent.id),
  ]);
  if (!isSecondChanceSignupPubliclyVisible(parent.status, event.status)) return null;

  const excluded = new Set(subbedOut);
  const entered = event.players.filter(({ id }) => !excluded.has(id)).map(({ player_id }) => player_id);
  const main = new Set(mainIds);
  const signedUp = entered.filter(id => main.has(id));
  const { pending } = await unenteredPlayers(pg, child.id, eligible, entered);
  const [pendingNames, signedUpNames] = await Promise.all([
    withNames(pg, pending.filter(id => main.has(id))),
    withNames(pg, signedUp),
  ]);
  return {
    second_chance_id: child.id,
    pending_players: pendingNames,
    pending: pendingNames.map(player => player.full_name),
    signed_up: signedUpNames.map(player => player.full_name),
    other_signups: entered.length - signedUp.length,
    knocked_out: eligible.length,
    entry_fee: event.entry_fee_per_player,
  };
}

async function rosterOf(
  ex: Executor,
  child: { id: string; status: EventStatus; parent_event_id: string }
): Promise<SecondChanceRoster> {
  const parent = await eventDb.getEventLink(ex, child.parent_event_id);
  if (!parent) throw new NotFoundError('Main event not found');
  const [eligible, entered, inMainEvent] = await Promise.all([
    eligibleSecondChancePlayerIds(ex, parent),
    playerDb.getPlayerIdsInEvent(ex, child.id),
    playerDb.getPlayerIdsInEvent(ex, parent.id),
  ]);
  const eligibleSet = new Set(eligible);
  const mainEventSet = new Set(inMainEvent);
  const canSync = child.status === 'created' || child.status === 'pre-bracket';
  const { pending, declined } = canSync
    ? await unenteredPlayers(ex, child.id, eligible, entered)
    : { pending: [], declined: [] };
  return {
    parent_event_id: parent.id,
    parent_status: parent.status,
    status: child.status,
    pending: await withNames(ex, pending),
    declined: await withNames(ex, declined),
    not_eliminated: canSync ? await withNames(ex, entered.filter((id) => mainEventSet.has(id) && !eligibleSet.has(id))) : [],
    can_sync: canSync,
  };
}

/** Who is out of the main event but not entered here, and the reverse. */
export async function getSecondChanceRoster(eventId: string): Promise<SecondChanceRoster> {
  const { pg } = await authorizeEventAdmin(eventId);
  return rosterOf(pg, await requireSecondChanceLink(pg, eventId));
}

export async function setSecondChanceDecline(
  eventId: string,
  playerId: string,
  declined: boolean
): Promise<SecondChanceRoster> {
  const { pg } = await authorizeEventAdmin(eventId);
  const link = await requireSecondChanceLink(pg, eventId);
  return withTransaction(pg, async tx => {
    await lockEvents(tx, [link.parent_event_id, link.id]);
    const child = await eventDb.getEventLink(tx, link.id, { lock: 'share' });
    if (!child) throw new NotFoundError('Event not found');
    if (child.status !== 'created' && child.status !== 'pre-bracket') {
      throw new BadRequestError('Signups can only be changed before the second-chance bracket starts');
    }

    if (!declined) await declineDb.deleteDecline(tx, child.id, playerId);
    const roster = await rosterOf(tx, { ...child, parent_event_id: link.parent_event_id });
    if (!declined || roster.declined.some(player => player.player_id === playerId)) return roster;

    const player = roster.pending.find(player => player.player_id === playerId);
    if (!player) throw new BadRequestError('That player is not awaiting second-chance signup');
    await declineDb.insertDecline(tx, child.id, playerId);
    return {
      ...roster,
      pending: roster.pending.filter(p => p.player_id !== playerId),
      declined: [...roster.declined, player].sort((a, b) => a.full_name.localeCompare(b.full_name)),
    };
  });
}

/**
 * Enter `playerId` (or, when omitted, every pending player) knocked out of the main event.
 * Never removes anyone: a player who is no longer out of the main event is only reported,
 * for the organizer to remove. Seeding scores are recomputed for everyone when the bracket starts.
 *
 * Only `player_id` carries over. The child has its own entry fee, so payment_type
 * starts NULL (the pre-bracket → bracket gate then asks for the second entry); pool
 * and qualification_seed stay NULL (singles, no qualification round); pfa_score is
 * computed fresh over the normal PFA window, which now includes the parent's frames.
 */
export async function syncSecondChancePlayers(
  eventId: string,
  playerId?: string
): Promise<SecondChanceRoster & { added: number }> {
  const { pg, user } = await authorizeEventAdmin(eventId);
  // parent_event_id never changes, so it is safe to read before taking the locks.
  const { parent_event_id: parentEventId } = await requireSecondChanceLink(pg, eventId);

  const { roster, added } = await withTransaction(pg, async (tx) => {
    // Both event locks, in id order: holding the parent's freezes its bracket results.
    await lockEvents(tx, [parentEventId, eventId]);
    const child = await eventDb.getEventLink(tx, eventId, { lock: 'update' });
    const parent = await eventDb.getEventLink(tx, parentEventId);
    const event = await eventDb.getEventById(tx, eventId);
    if (!child || !parent || !event) throw new NotFoundError('Event not found');
    if (child.status !== 'created' && child.status !== 'pre-bracket') {
      throw new BadRequestError('Players can only be added before the second-chance bracket starts');
    }

    const entered = await playerDb.getPlayerIdsInEvent(tx, eventId);
    const eligible = await eligibleSecondChancePlayerIds(tx, parent);
    const { pending, declined } = await unenteredPlayers(tx, eventId, eligible, entered);
    if (playerId !== undefined && !pending.includes(playerId) && !declined.includes(playerId)) {
      throw new BadRequestError(entered.includes(playerId)
        ? 'That player is already entered'
        : eligible.includes(playerId)
          ? 'That player was substituted out of this event'
          : 'That player has not been knocked out of the main event');
    }
    const newPlayerIds = playerId === undefined ? pending : [playerId];
    if (newPlayerIds.length > 0) {
      const pfaScores = await computePfaScores(tx, newPlayerIds, {
        leagueId: event.league_id, puttDistanceFt: event.putt_distance_ft,
      });
      await eventPlayerDb.insertScoredEventPlayers(tx, eventId, newPlayerIds.map((playerId) => {
        const { score, scoringMethod } = pfaScores.get(playerId)!;
        return { player_id: playerId, pfa_score: score, scoring_method: scoringMethod };
      }), event.putt_distance_ft);
      // Last: it takes the league handicap lock.
      await refreshEntrySnapshots(tx, eventId);
    }
    return {
      roster: await rosterOf(tx, { ...child, parent_event_id: parentEventId }),
      added: newPlayerIds.length,
    };
  });

  logger.info('Second-chance players synced', {
    userId: user.id,
    action: 'sync_second_chance_players',
    eventId,
    parentEventId,
    playerId,
    added,
    outcome: 'success',
  });
  return { ...roster, added };
}
