import 'server-only';
import { and, asc, count, desc, eq, exists, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { user_emails } from '@/lib/db/auth-schema';
import { toIsoTimestamp } from '@/lib/db/mappers';
import { deletion_copies, event_players, events, league_admins, leagues, owner_comps, owner_nights, owner_subscriptions } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import type { DeletedItem, SiteEventFilters, SiteLeagueAdmin, SiteLeagueRow, SiteOwnerRow } from '@/lib/types/site-admin';

/** Whether the account on a `league_admins` row has a live subscription. */
function hasLiveSubscription(ex: Executor) {
  return exists(ex.select({ one: sql`1` }).from(owner_subscriptions).where(and(
    eq(owner_subscriptions.open_owner_id, league_admins.user_id),
    inArray(owner_subscriptions.status, ['active', 'past_due']),
  )));
}

/** Keep event aggregates independent of the number of admins. Both reads share a transaction. */
export async function listSiteLeagues(ex: Executor, leagueId?: string): Promise<SiteLeagueRow[]> {
  const rows = await ex.select({
    id: leagues.id,
    name: leagues.name,
    city: leagues.city,
    historyVerified: leagues.history_verified,
    createdAt: leagues.created_at,
    eventCount: count(events.id),
    activeEventCount: sql<number>`count(*) filter (where ${events.status} <> 'completed')`.mapWith(Number),
    liveEventId: sql<string | null>`(array_agg(${events.id} order by ${events.event_date} desc, ${events.id})
      filter (where ${events.status} = 'bracket'))[1]`,
    nextEventDate: sql<string | null>`min(${events.event_date}) filter (where ${events.status} <> 'completed')`,
    lastEventDate: sql<string | null>`max(${events.event_date})`,
  }).from(leagues)
    .leftJoin(events, eq(events.league_id, leagues.id))
    .where(leagueId ? eq(leagues.id, leagueId) : undefined)
    .groupBy(leagues.id)
    .orderBy(asc(leagues.name), asc(leagues.id));

  const members = await ex.select({
    leagueId: league_admins.league_id,
    userId: league_admins.user_id,
    role: league_admins.role,
    email: user_emails.email,
    subscribed: sql<boolean>`${and(eq(league_admins.role, 'owner'), hasLiveSubscription(ex))}`,
  }).from(league_admins)
    .leftJoin(user_emails, eq(user_emails.id, league_admins.user_id))
    .where(leagueId ? eq(league_admins.league_id, leagueId) : undefined)
    .orderBy(asc(league_admins.role), asc(user_emails.email), asc(league_admins.user_id));
  const byLeague = new Map<string, SiteLeagueAdmin[]>();
  const subscribedLeagues = new Set<string>();
  for (const { leagueId, subscribed, ...admin } of members) {
    if (subscribed) subscribedLeagues.add(leagueId);
    const admins = byLeague.get(leagueId) ?? [];
    admins.push(admin);
    byLeague.set(leagueId, admins);
  }
  return rows.map(row => {
    const admins = byLeague.get(row.id) ?? [];
    return {
      ...row, createdAt: toIsoTimestamp(row.createdAt),
      admins, owner: admins.find(member => member.role === 'owner') ?? null,
      subscribed: subscribedLeagues.has(row.id),
    };
  });
}

export async function listSiteOwners(ex: Executor): Promise<SiteOwnerRow[]> {
  // Grouped before joining, so an owner's nights aren't multiplied by their leagues.
  const nights = ex.select({ ownerId: owner_nights.owner_id, used: count().as('used') })
    .from(owner_nights)
    .where(isNull(owner_nights.released_at))
    .groupBy(owner_nights.owner_id)
    .as('nights');
  const rows = await ex.select({
    userId: league_admins.user_id,
    email: user_emails.email,
    compOwnerId: owner_comps.owner_id,
    through: owner_comps.covered_through,
    subscribed: sql<boolean>`${hasLiveSubscription(ex)}`,
    nightsUsed: nights.used,
    league: { id: leagues.id, name: leagues.name, city: leagues.city },
  }).from(league_admins)
    .innerJoin(leagues, eq(leagues.id, league_admins.league_id))
    .leftJoin(owner_comps, eq(owner_comps.owner_id, league_admins.user_id))
    .leftJoin(nights, eq(nights.ownerId, league_admins.user_id))
    .leftJoin(user_emails, eq(user_emails.id, league_admins.user_id))
    .where(eq(league_admins.role, 'owner'))
    .orderBy(asc(user_emails.email), asc(league_admins.user_id), asc(leagues.name), asc(leagues.id));
  const owners = new Map<string, SiteOwnerRow>();
  for (const { userId, email, compOwnerId, through, subscribed, nightsUsed, league } of rows) {
    const owner = owners.get(userId);
    if (owner) owner.leagues.push(league);
    else owners.set(userId, {
      userId, email, coverage: compOwnerId ? { through } : null, subscribed, nightsUsed: nightsUsed ?? 0, leagues: [league],
    });
  }
  return [...owners.values()];
}

export async function updateSiteLeague(
  ex: Executor, leagueId: string, patch: { name?: string; city?: string | null; history_verified?: boolean }
) {
  await ex.update(leagues).set({ ...patch, updated_at: sql`now()` }).where(eq(leagues.id, leagueId));
}

/** Caller holds the league row. Demotes first, because the unique index allows one owner. */
export async function setLeagueOwner(ex: Executor, leagueId: string, userId: string) {
  await ex.update(league_admins).set({ role: 'admin' })
    .where(and(eq(league_admins.league_id, leagueId), eq(league_admins.role, 'owner')));
  await ex.insert(league_admins).values({ league_id: leagueId, user_id: userId, role: 'owner' })
    .onConflictDoUpdate({ target: [league_admins.league_id, league_admins.user_id], set: { role: 'owner' } });
}

export async function listSiteEvents(ex: Executor, filters: SiteEventFilters, eventId?: string) {
  return ex.select({
    id: events.id,
    leagueId: events.league_id,
    leagueName: leagues.name,
    eventDate: events.event_date,
    location: events.location,
    status: events.status,
    linkType: events.link_type,
    parentEventId: events.parent_event_id,
    doubleGrandFinal: events.double_grand_final,
    playerCount: ex.$count(event_players, eq(event_players.event_id, events.id)),
  }).from(events)
    .innerJoin(leagues, eq(leagues.id, events.league_id))
    .where(and(
      eventId ? eq(events.id, eventId) : undefined,
      filters.status ? eq(events.status, filters.status) : undefined,
      filters.leagueId ? eq(events.league_id, filters.leagueId) : undefined,
      filters.from ? gte(events.event_date, filters.from) : undefined,
      filters.to ? lte(events.event_date, filters.to) : undefined,
    ))
    .orderBy(desc(events.event_date), asc(events.id));
}

/** Never select `rows` here: it holds the whole copy, including access codes and payment types. */
export async function listDeletedItems(ex: Executor): Promise<DeletedItem[]> {
  const newest = ex.selectDistinctOn([deletion_copies.kind, deletion_copies.target_id], { id: deletion_copies.id })
    .from(deletion_copies)
    .orderBy(deletion_copies.kind, deletion_copies.target_id, desc(deletion_copies.id))
    .as('newest');
  const rows = await ex.select({
    id: deletion_copies.id,
    kind: sql<DeletedItem['kind']>`${deletion_copies.kind}`,
    targetId: deletion_copies.target_id,
    label: deletion_copies.label,
    deletedAt: deletion_copies.deleted_at,
    deletedBy: user_emails.email,
    restored: sql<boolean>`case ${deletion_copies.kind}
      when 'event' then exists (select 1 from ${events} where ${events.id} = ${deletion_copies.target_id})
      else exists (select 1 from ${leagues} where ${leagues.id} = ${deletion_copies.target_id}) end`,
  }).from(deletion_copies)
    .innerJoin(newest, eq(newest.id, deletion_copies.id))
    .leftJoin(user_emails, eq(user_emails.id, deletion_copies.deleted_by))
    .orderBy(desc(deletion_copies.id));
  return rows.map(row => ({ ...row, deletedAt: toIsoTimestamp(row.deletedAt) }));
}

export async function hasNewerCopy(ex: Executor, copyId: number) {
  const rows = await ex.execute(sql`
    select 1 from putting_league.deletion_copies c
    join putting_league.deletion_copies newer using (kind, target_id)
    where c.id = ${copyId} and newer.id > c.id limit 1
  `);
  return rows.length > 0;
}
