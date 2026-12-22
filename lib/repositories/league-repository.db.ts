import 'server-only';
import { and, asc, count, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { active_user_emails, user_emails } from '@/lib/db/auth-schema';
import { toIsoTimestamp } from '@/lib/db/mappers';
import type { Executor } from '@/lib/db/tx';
import { event_players, events, league_admins, leagues } from '@/lib/db/schema';
import { InternalError, NotFoundError } from '@/lib/errors';
import type { EventLinkType, EventStatus } from '@/lib/types/event';
import type { PublicEvent, PublicLeagueDetail } from '@/lib/types/public';

export type LeagueAdminRole = (typeof league_admins.$inferSelect)['role'];

export interface LeagueData {
  id: string;
  name: string;
  city: string | null;
  created_at: string;
}

export interface LeagueAdminWithEmailRecord {
  user_id: string;
  role: string;
  email: string | null;
}

function mapLeague(row: typeof leagues.$inferSelect): LeagueData {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    created_at: toIsoTimestamp(row.created_at),
  };
}

/**
 * This SQL predicate must match isEventPubliclyVisible in
 * lib/services/auth/visibility.ts. League admins may also see their private events.
 */
function eventVisibleTo(viewerUserId: string | null, isSiteAdmin: boolean): SQL {
  if (viewerUserId && isSiteAdmin) return sql`true`;
  const publiclyVisible = or(
    eq(events.status, 'bracket'),
    eq(events.status, 'completed'),
    and(eq(events.status, 'pre-bracket'), eq(events.qualification_round_enabled, true))
  )!;

  if (viewerUserId === null) return publiclyVisible;

  return or(
    publiclyVisible,
    sql`exists (
      select 1 from ${league_admins}
      where ${league_admins.league_id} = ${events.league_id}
        and ${league_admins.user_id} = ${viewerUserId}
    )`
  )!;
}

/** The user's role in the league, or null when they aren't one of its admins. */
export async function getLeagueAdminRole(
  ex: Executor,
  leagueId: string,
  userId: string
): Promise<LeagueAdminRole | null> {
  const rows = await ex
    .select({ role: league_admins.role })
    .from(league_admins)
    .where(and(eq(league_admins.league_id, leagueId), eq(league_admins.user_id, userId)))
    .limit(1);
  return rows[0]?.role ?? null;
}

/** Null when the league has no owner. */
export async function getLeagueOwnerId(ex: Executor, leagueId: string): Promise<string | null> {
  const [row] = await ex.select({ userId: league_admins.user_id }).from(league_admins)
    .where(and(eq(league_admins.league_id, leagueId), eq(league_admins.role, 'owner')));
  return row?.userId ?? null;
}

/** Whether the user is an admin (any role) of at least one league. */
export async function isAnyLeagueAdmin(ex: Executor, userId: string): Promise<boolean> {
  const rows = await ex
    .select({ id: league_admins.id })
    .from(league_admins)
    .where(eq(league_admins.user_id, userId))
    .limit(1);
  return rows.length > 0;
}

export async function ownsAnyLeague(ex: Executor, userId: string): Promise<boolean> {
  const rows = await ex
    .select({ id: league_admins.id })
    .from(league_admins)
    .where(and(eq(league_admins.user_id, userId), eq(league_admins.role, 'owner')))
    .limit(1);
  return rows.length > 0;
}

export async function getLeagueById(ex: Executor, leagueId: string): Promise<LeagueData | null> {
  const rows = await ex.select().from(leagues).where(eq(leagues.id, leagueId)).limit(1);
  return rows[0] ? mapLeague(rows[0]) : null;
}

/** Serialize membership and ownership changes without blocking event FK checks. */
export async function lockLeagueForWrite(ex: Executor, leagueId: string, lock: 'no key update' | 'update' = 'no key update') {
  const [row] = await ex.select({ name: leagues.name, city: leagues.city, historyVerified: leagues.history_verified }).from(leagues)
    .where(eq(leagues.id, leagueId)).for(lock);
  if (!row) throw new NotFoundError('League not found');
  return row;
}

/** Manage leagues is strictly the caller's own memberships, even with site access. */
export async function listManagedLeagues(
  ex: Executor,
  userId: string
): Promise<Array<LeagueData & { role: LeagueAdminRole }>> {
  const rows = await ex
    .select({ league: leagues, role: league_admins.role })
    .from(leagues)
    .innerJoin(league_admins, eq(league_admins.league_id, leagues.id))
    .where(eq(league_admins.user_id, userId));
  return rows.map(({ league, role }) => ({ ...mapLeague(league), role }));
}

export async function insertLeague(
  ex: Executor,
  leagueId: string,
  name: string,
  city: string | null
): Promise<void> {
  await ex.insert(leagues).values({ id: leagueId, name, city });
}

export async function insertLeagueAdmin(
  ex: Executor,
  leagueId: string,
  userId: string,
  role: LeagueAdminRole
): Promise<void> {
  await ex.insert(league_admins).values({ league_id: leagueId, user_id: userId, role });
}

export async function fetchLeague(ex: Executor, leagueId: string): Promise<LeagueData> {
  const league = await getLeagueById(ex, leagueId);
  if (!league) throw new InternalError('Failed to fetch league: league not found');
  return league;
}

export async function getLeagueAdminByUserAndLeague(
  ex: Executor,
  leagueId: string,
  userId: string
): Promise<{ id: string } | null> {
  const rows = await ex
    .select({ id: league_admins.id })
    .from(league_admins)
    .where(and(eq(league_admins.league_id, leagueId), eq(league_admins.user_id, userId)))
    .limit(1);
  return rows[0] ?? null;
}

/** Fetch every admin and their account email in one query. */
export async function getLeagueAdminsWithEmails(
  ex: Executor,
  leagueId: string
): Promise<LeagueAdminWithEmailRecord[]> {
  return ex
    .select({
      user_id: league_admins.user_id,
      role: league_admins.role,
      email: user_emails.email,
    })
    .from(league_admins)
    .leftJoin(user_emails, eq(user_emails.id, league_admins.user_id))
    .where(eq(league_admins.league_id, leagueId));
}

/** Resolve exactly one active, non-anonymous account for a league role. */
export async function getUserIdByEmail(ex: Executor, email: string): Promise<string | null> {
  const normalized = email.trim().toLowerCase();
  const rows = await ex
    .select({ id: active_user_emails.id })
    .from(active_user_emails)
    .where(sql`lower(${active_user_emails.email}) = ${normalized}`)
    .limit(2);
  // An ambiguous email must never select an arbitrary account for a local role.
  return rows.length === 1 ? rows[0].id : null;
}

export async function deleteLeagueAdmin(
  ex: Executor,
  leagueId: string,
  userId: string
): Promise<boolean> {
  // Check the role in the DELETE itself, including for a site admin acting on another user.
  const deleted = await ex.delete(league_admins)
    .where(and(
      eq(league_admins.league_id, leagueId),
      eq(league_admins.user_id, userId),
      eq(league_admins.role, 'admin')
    ))
    .returning({ id: league_admins.id });
  return deleted.length > 0;
}

export async function deleteLeague(ex: Executor, leagueId: string): Promise<void> {
  const deleted = await ex
    .delete(leagues)
    .where(eq(leagues.id, leagueId))
    .returning({ id: leagues.id });
  if (deleted.length === 0) throw new NotFoundError('League not found');
}

export interface LeagueSummaryEvent {
  id: string;
  event_date: string;
  status: EventStatus;
  parent_event_id: string | null;
  link_type: EventLinkType | null;
  qualification_round_enabled: boolean;
  double_grand_final: boolean;
}

export interface LeagueWithVisibleEvents {
  id: string;
  name: string;
  city: string | null;
  /** Newest first. */
  events: LeagueSummaryEvent[];
}

/** Every league with at least one event the viewer can see, by name, with those events. */
export async function getAllLeagues(
  ex: Executor,
  viewerUserId: string | null,
  isSiteAdmin = false
): Promise<LeagueWithVisibleEvents[]> {
  const rows = await ex
    .select({
      league_id: leagues.id,
      name: leagues.name,
      city: leagues.city,
      id: events.id,
      event_date: events.event_date,
      status: events.status,
      parent_event_id: events.parent_event_id,
      link_type: events.link_type,
      qualification_round_enabled: events.qualification_round_enabled,
      double_grand_final: events.double_grand_final,
    })
    .from(leagues)
    .innerJoin(events, and(eq(events.league_id, leagues.id), eventVisibleTo(viewerUserId, isSiteAdmin)))
    .orderBy(asc(leagues.name), asc(leagues.id), desc(events.event_date));

  const byLeague = new Map<string, LeagueWithVisibleEvents>();
  for (const { league_id, name, city, ...event } of rows) {
    let league = byLeague.get(league_id);
    if (!league) byLeague.set(league_id, (league = { id: league_id, name, city, events: [] }));
    league.events.push(event);
  }
  return [...byLeague.values()];
}

export async function getLeagueWithEvents(
  ex: Executor,
  leagueId: string,
  viewerUserId: string | null,
  isSiteAdmin = false
): Promise<Omit<PublicLeagueDetail, 'events'> & { events: Array<Omit<PublicEvent, 'match_progress'> & { double_grand_final: boolean }> } | null> {
  const leagueRows = await ex
    .select({ id: leagues.id, name: leagues.name, city: leagues.city })
    .from(leagues)
    .where(eq(leagues.id, leagueId))
    .limit(1);
  const league = leagueRows[0];
  if (!league) return null;

  const eventRows = await ex
    .select({
      id: events.id,
      event_date: events.event_date,
      location: events.location,
      status: events.status,
      parent_event_id: events.parent_event_id,
      link_type: events.link_type,
      double_grand_final: events.double_grand_final,
    })
    .from(events)
    .where(and(eq(events.league_id, leagueId), eventVisibleTo(viewerUserId, isSiteAdmin)))
    .orderBy(desc(events.event_date));

  const eventIds = eventRows.map((event) => event.id);
  const participantRows = eventIds.length === 0
    ? []
    : await ex
        .select({ event_id: event_players.event_id, participant_count: count(event_players.id) })
        .from(event_players)
        .where(inArray(event_players.event_id, eventIds))
        .groupBy(event_players.event_id);
  const participantsByEvent = new Map(
    participantRows.map((row) => [row.event_id, Number(row.participant_count)])
  );
  const visibleIds = new Set(eventIds);
  const publicEvents = eventRows.map((event) => ({
    ...event,
    // A hidden parent's id must not leak through its visible child.
    parent_event_id: event.parent_event_id && visibleIds.has(event.parent_event_id) ? event.parent_event_id : null,
    participant_count: participantsByEvent.get(event.id) ?? 0,
  }));

  return {
    ...league,
    event_count: publicEvents.length,
    events: publicEvents,
  };
}
