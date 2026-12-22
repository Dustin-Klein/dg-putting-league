import 'server-only';
import { LEAGUE_NAME_ERROR, leagueNameSchema, type LeagueNightEvent, type LeagueWithRole } from '@/lib/types/league';
import type { PublicLeagueDetail, PublicLeagueStatus, PublicLeagueSummary } from '@/lib/types/public';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '@/lib/errors';
import {
  authorizeAuthenticated,
  authorizeLeagueCreation,
  authorizeLeagueOwner,
  authorizePublicRead,
  getViewer,
  type Db,
} from '@/lib/services/auth';
import { setFreeNightsReleased } from '@/lib/repositories/billing-repository.db';
import { saveDeletionCopy } from '@/lib/repositories/deletion-copy-repository.db';
import { lockEvents, lockLeagueHandicap, withTransaction, type Tx } from '@/lib/db/tx';
import { isSiteAdmin as hasSiteGrant, lockSiteAdministration } from '@/lib/repositories/site-admin-repository.db';
import { isUuid } from '@/lib/utils/uuid';
import * as leagueRepo from '@/lib/repositories/league-repository.db';
import * as bracketRepo from '@/lib/repositories/bracket-repository.db';
import * as eventRepo from '@/lib/repositories/event-repository.db';
import * as frameRepo from '@/lib/repositories/frame-repository.db';
import * as laneRepo from '@/lib/repositories/lane-repository.db';
import { matchProgress } from '@/lib/utils/event-progress';
import { currentNight, groupEventsIntoNights, nightState, seasonSummary } from '@/lib/utils/league-nights';

export interface LeagueAdminWithEmail {
  userId: string;
  email: string;
  role: string;
}

const PUBLIC_STATUS_ORDER: PublicLeagueStatus[] = ['live', 'qualifying', 'scheduled', 'idle'];

/** Leagues with an event the viewer can see: live first, then by latest event, then name. */
export async function getPublicLeagues(): Promise<PublicLeagueSummary[]> {
  const { pg } = authorizePublicRead();
  const viewer = await getViewer();
  const leagues = await leagueRepo.getAllLeagues(pg, viewer?.id ?? null, viewer?.isSiteAdmin ?? false);

  const liveNights = new Map(leagues.map((league) => [
    league.id,
    groupEventsIntoNights(league.events).find((night) => nightState(night) === 'live'),
  ]));
  const liveEvents = [...liveNights.values()].flatMap((night) =>
    night ? [night.main, ...night.secondChances].filter((event) => event.status === 'bracket') : []
  );
  const progress = await bracketRepo.getBracketProgressRows(pg, liveEvents.map((event) => event.id));

  const summaries = leagues.map((league): PublicLeagueSummary => {
    const night = liveNights.get(league.id);
    const status: PublicLeagueStatus = night
      ? 'live'
      : league.events.some((event) => event.status === 'pre-bracket' && event.qualification_round_enabled)
        ? 'qualifying'
        : league.events.some((event) => event.status !== 'completed')
          ? 'scheduled'
          : 'idle';
    return {
      id: league.id,
      name: league.name,
      city: league.city,
      event_count: league.events.length,
      season: seasonSummary(league.events),
      status,
      live_events: night
        ? [night.main, ...night.secondChances]
            .filter((event) => event.status === 'bracket')
            .map((event) => {
              const rows = progress.get(event.id);
              return {
                id: event.id,
                second_chance: event.link_type === 'second_chance',
                match_progress: rows ? matchProgress(rows, event.double_grand_final) : null,
              };
            })
        : [],
    };
  });

  return summaries.sort((a, b) =>
    PUBLIC_STATUS_ORDER.indexOf(a.status) - PUBLIC_STATUS_ORDER.indexOf(b.status)
    || (b.season.latest_event_date ?? '').localeCompare(a.season.latest_event_date ?? '')
    || a.name.localeCompare(b.name)
  );
}

export async function getPublicLeagueWithEvents(leagueId: string): Promise<PublicLeagueDetail> {
  const { pg } = authorizePublicRead();
  return loadPublicLeague(pg, leagueId, await getViewer());
}

/**
 * The public league page: the league, and whether the viewer is one of its recorded owners or
 * admins. Site access alone doesn't count. Kept out of the public API's league shape.
 */
export async function getPublicLeaguePage(
  leagueId: string
): Promise<{ league: PublicLeagueDetail; viewerIsLeagueAdmin: boolean }> {
  const { pg } = authorizePublicRead();
  const viewer = await getViewer();
  const league = await loadPublicLeague(pg, leagueId, viewer);
  const role = viewer && await leagueRepo.getLeagueAdminRole(pg, leagueId, viewer.id);
  return { league, viewerIsLeagueAdmin: Boolean(role) };
}

async function loadPublicLeague(
  pg: Db,
  leagueId: string,
  viewer: Awaited<ReturnType<typeof getViewer>>
): Promise<PublicLeagueDetail> {
  const league = isUuid(leagueId)
    ? await leagueRepo.getLeagueWithEvents(pg, leagueId, viewer?.id ?? null, viewer?.isSiteAdmin ?? false)
    : null;

  if (!league) {
    throw new NotFoundError('League not found');
  }

  const live = league.events.filter((event) => event.status === 'bracket').map((event) => event.id);
  const progress = await bracketRepo.getBracketProgressRows(pg, live);
  return {
    ...league,
    events: league.events.map(({ double_grand_final, ...event }) => {
      const rows = progress.get(event.id);
      return { ...event, match_progress: rows ? matchProgress(rows, double_grand_final) : null };
    }),
  };
}

/**
 * Get league by ID
 */
export async function getLeague(leagueId: string) {
  const { pg } = authorizePublicRead();
  if (!isUuid(leagueId)) return null;
  return leagueRepo.getLeagueById(pg, leagueId);
}

const NIGHT_KIND_ORDER = ['live', 'next', 'latest'] as const;

/**
 * The leagues the user administers, each with its season and current night: live leagues
 * first, then the soonest next night, then the latest finished one, then leagues with no events.
 */
export async function getUserAdminLeagues(): Promise<LeagueWithRole[]> {
  const { user, pg } = await authorizeAuthenticated();
  const leagues = await leagueRepo.listManagedLeagues(pg, user.id);
  if (leagues.length === 0) return [];

  const events = await eventRepo.getEventsByLeagueIds(pg, leagues.map(league => league.id));
  const eventsByLeague = new Map<string, eventRepo.EventWithCounts[]>();
  for (const event of events) {
    const group = eventsByLeague.get(event.league_id);
    if (group) group.push(event);
    else eventsByLeague.set(event.league_id, [event]);
  }
  const current = new Map(leagues.map((league) => [
    league.id,
    currentNight(groupEventsIntoNights(eventsByLeague.get(league.id) ?? [])),
  ]));
  const nightEvents = [...current.values()].flatMap((entry) =>
    entry ? [entry.night.main, ...entry.night.secondChances] : []
  );
  const [progress, borrowed] = await Promise.all([
    bracketRepo.getBracketProgressRows(pg, nightEvents.filter((event) => event.status === 'bracket').map((event) => event.id)),
    laneRepo.getBorrowedLaneLabels(
      pg,
      nightEvents.filter((event) => event.link_type === 'second_chance' && event.status !== 'completed').map((event) => event.id)
    ),
  ]);
  const nightEvent = (event: eventRepo.EventWithCounts): LeagueNightEvent => {
    const rows = progress.get(event.id);
    return {
      id: event.id,
      event_date: event.event_date,
      status: event.status,
      link_type: event.link_type,
      qualification_round_enabled: event.qualification_round_enabled,
      participant_count: event.participant_count,
      paid_count: event.paid_count,
      lane_count: event.lane_count,
      entry_fee_per_player: event.entry_fee_per_player,
      match_progress: rows ? matchProgress(rows, event.double_grand_final) : null,
      borrowed_lane_labels: borrowed.get(event.id) ?? [],
    };
  };

  const result = leagues.map((league): LeagueWithRole => {
    const leagueEvents = eventsByLeague.get(league.id) ?? [];
    const entry = current.get(league.id);
    return {
      ...league,
      eventCount: leagueEvents.length,
      activeEventCount: leagueEvents.filter((event) => event.status !== 'completed').length,
      season: seasonSummary(leagueEvents),
      currentNight: entry
        ? { kind: entry.kind, main: nightEvent(entry.night.main), secondChances: entry.night.secondChances.map(nightEvent) }
        : null,
    };
  });

  const rank = (league: LeagueWithRole) =>
    league.currentNight ? NIGHT_KIND_ORDER.indexOf(league.currentNight.kind) : NIGHT_KIND_ORDER.length;
  return result.sort((a, b) => {
    const byKind = rank(a) - rank(b);
    if (byKind !== 0) return byKind;
    const dateA = a.currentNight?.main.event_date ?? '';
    const dateB = b.currentNight?.main.event_date ?? '';
    const byDate = a.currentNight?.kind === 'next' ? dateA.localeCompare(dateB) : dateB.localeCompare(dateA);
    return byDate || a.name.localeCompare(b.name);
  });
}

type CreateLeagueInput = {
  name: string;
  city?: string | null;
};

export function parseLeagueName(value: string): string {
  const parsed = leagueNameSchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestError(LEAGUE_NAME_ERROR);
  }
  return parsed.data;
}

/**
 * Create a new league with the current user as owner
 */
export async function createLeague(input: CreateLeagueInput) {
  const { user, pg } = await authorizeLeagueCreation();

  const name = parseLeagueName(input.name);
  const leagueId = crypto.randomUUID();

  return withTransaction(pg, async (tx) => {
    await leagueRepo.insertLeague(tx, leagueId, name, input.city ?? null);
    await leagueRepo.insertLeagueAdmin(tx, leagueId, user.id, 'owner');
    return leagueRepo.fetchLeague(tx, leagueId);
  });
}

/**
 * Get all league admins with emails
 */
export async function getLeagueAdminsForOwner(leagueId: string): Promise<LeagueAdminWithEmail[]> {
  const { pg } = await authorizeLeagueOwner(leagueId);
  const admins = await leagueRepo.getLeagueAdminsWithEmails(pg, leagueId);
  return admins.map((admin) => ({
    userId: admin.user_id,
    email: admin.email ?? 'Unknown',
    role: admin.role,
  }));
}

/**
 * Check if current user is the league owner
 */
export async function checkIsLeagueOwner(leagueId: string): Promise<boolean> {
  const { user, pg } = await authorizeAuthenticated();
  if (!isUuid(leagueId)) return false;
  return (await leagueRepo.getLeagueAdminRole(pg, leagueId, user.id)) === 'owner';
}

/** UI capability for deleting a league and managing its administrators. */
export async function canManageLeague(leagueId: string): Promise<boolean> {
  try {
    await authorizeLeagueOwner(leagueId);
    return true;
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof NotFoundError) return false;
    throw error;
  }
}

/** Serialize site-authorized owner writes with grant revocation. A real
 * owner retains their own rights if the site grant was revoked while waiting. */
async function ownerWrite<T>(
  access: Awaited<ReturnType<typeof authorizeLeagueOwner>>,
  leagueId: string,
  lock: (tx: Tx, leagueId: string) => Promise<T>,
  write: (tx: Tx, locked: T) => Promise<void>
): Promise<void> {
  await withTransaction(access.pg, async tx => {
    if (access.isSiteAdmin) await lockSiteAdministration(tx);
    const siteAccess = access.isSiteAdmin && await hasSiteGrant(tx, access.user.id);
    // A transfer may have demoted the local owner since the initial authorization.
    const locked = await lock(tx, leagueId);
    if (!siteAccess && await leagueRepo.getLeagueAdminRole(tx, leagueId, access.user.id) !== 'owner') {
      throw new ForbiddenError();
    }
    await write(tx, locked);
  });
}

export async function deleteLeague(leagueId: string): Promise<void> {
  const access = await authorizeLeagueOwner(leagueId);
  await ownerWrite(access, leagueId, lockLeagueForDelete, (tx, league) => deleteLeagueTx(tx, league, access.user.id));
}

export async function lockLeagueForDelete(tx: Tx, id: string) {
  const leagueId = id.toLowerCase();
  const ids = await eventRepo.listLeagueEventIds(tx, leagueId);
  await lockEvents(tx, ids);
  const league = await leagueRepo.lockLeagueForWrite(tx, leagueId);
  const events = await eventRepo.lockEventRows(tx, ids);
  if (events.some(event => event.league_id !== leagueId)) throw new ConflictError('League events changed.');
  await eventRepo.lockEventMatchesAndLanes(tx, ids);
  await lockLeagueHandicap(tx, leagueId);
  // Event creation takes the handicap lock before its FK check. Only now block
  // new references and reject a cascade onto an event whose lock we missed.
  await leagueRepo.lockLeagueForWrite(tx, leagueId, 'update');
  const locked = new Set(ids);
  if ((await eventRepo.listLeagueEventIds(tx, leagueId)).some(id => !locked.has(id))) {
    throw new ConflictError('League events changed. Reload the league before deleting.');
  }
  const unstarted = events.filter(event => event.status === 'created').map(event => event.id);
  return { leagueId, name: league.name, eventIds: ids, unstarted };
}

/** Hand-entered frames can also contain results belonging to other leagues. */
export async function deleteLeagueTx(
  tx: Tx, { leagueId, name, eventIds, unstarted }: Awaited<ReturnType<typeof lockLeagueForDelete>>, actorId: string
): Promise<void> {
  const frameIds = await frameRepo.getUnlinkedMatchFrameIdsForLeague(tx, leagueId);
  await saveDeletionCopy(tx, { kind: 'league', targetId: leagueId, actorId, label: name, eventIds });
  await setFreeNightsReleased(tx, unstarted, true);
  await leagueRepo.deleteLeague(tx, leagueId);
  await frameRepo.deleteEmptyUnlinkedMatchFrames(tx, frameIds);
}

/** Re-resolve after the membership write, which can wait behind a concurrent Auth change. */
export async function verifyLeagueAccountTx(tx: Tx, userId: string, email: string) {
  if (await leagueRepo.getUserIdByEmail(tx, email) !== userId) {
    throw new ConflictError('The account changed or is no longer eligible. Check the email and try again.');
  }
}

/**
 * Add a league admin by email
 */
export async function addLeagueAdmin(leagueId: string, email: string): Promise<void> {
  const access = await authorizeLeagueOwner(leagueId);

  const normalizedEmail = (email || '').trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!normalizedEmail || !emailRegex.test(normalizedEmail)) {
    throw new BadRequestError('Invalid email format');
  }

  await ownerWrite(access, leagueId, leagueRepo.lockLeagueForWrite, async tx => {
    const targetUserId = await leagueRepo.getUserIdByEmail(tx, normalizedEmail);
    if (!targetUserId) {
      throw new NotFoundError('No account found with that email');
    }

    if (targetUserId === access.user.id) {
      throw new BadRequestError('You cannot add yourself as a league administrator');
    }

    const existingAdmin = await leagueRepo.getLeagueAdminByUserAndLeague(tx, leagueId, targetUserId);
    if (existingAdmin) {
      throw new BadRequestError('User is already an admin');
    }

    await leagueRepo.insertLeagueAdmin(tx, leagueId, targetUserId, 'admin');
    await verifyLeagueAccountTx(tx, targetUserId, normalizedEmail);
  });
}

/**
 * Remove a league admin
 */
export async function removeLeagueAdmin(leagueId: string, targetUserId: string): Promise<void> {
  const access = await authorizeLeagueOwner(leagueId);

  if (targetUserId.toLowerCase() === access.user.id) {
    throw new BadRequestError('You cannot remove yourself as a league administrator');
  }

  await ownerWrite(access, leagueId, leagueRepo.lockLeagueForWrite, async tx => {
    if (!await leagueRepo.deleteLeagueAdmin(tx, leagueId, targetUserId)) {
      throw new BadRequestError('Only existing non-owner administrators can be removed');
    }
  });
}
