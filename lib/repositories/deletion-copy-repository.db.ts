import 'server-only';
import type { RestoreOptions } from '@/lib/types/deletion-copy';
import { sql, type SQL } from 'drizzle-orm';
import { InternalError } from '@/lib/errors';
import type { Tx } from '@/lib/db/tx';

type Copy = {
  kind: 'event' | 'league';
  targetId: string;
  actorId: string;
  label: string;
  eventIds: string[];
};

// Parent order is also the insert order for recovery.
export const eventTables = [
  'events', 'event_players', 'second_chance_declines', 'event_zone_distances', 'player_zone_evaluations',
  'lanes', 'lane_loans', 'teams', 'team_members', 'team_member_substitutions', 'event_placements',
  'qualification_rounds', 'qualification_frames', 'bracket_stage', 'bracket_group', 'bracket_round',
  'bracket_participant', 'bracket_match', 'bracket_match_game', 'match_frames', 'frame_results',
] as const;
export const leagueTables = [
  'leagues', 'league_admins', 'league_handicap_settings', 'league_handicap_zones',
  'league_player_settings', 'events', 'player_zone_periods', ...eventTables.slice(1),
] as const;

export async function saveDeletionCopy(tx: Tx, { kind, targetId, actorId, label, eventIds }: Copy) {
  const ids = sql`any(array[${sql.join(eventIds.map(id => sql`${id}`), sql`, `)}]::uuid[])`;
  const byEvent = sql`event_id = ${ids}`;
  const byLeague = sql`league_id = ${targetId}`;
  const stages = sql`select id from putting_league.bracket_stage where tournament_id = ${ids}`;
  const matches = sql`select id from putting_league.bracket_match where ${byEvent}`;
  const players = sql`select id from putting_league.event_players where ${byEvent}`;
  const linked = sql`bracket_match_id in (${matches})`;
  const result = sql`event_player_id in (${players}) or ${linked}`;
  const filters: Record<typeof leagueTables[number], SQL> = {
    leagues: sql`id = ${targetId}`,
    league_admins: byLeague, league_handicap_settings: byLeague, league_handicap_zones: byLeague,
    league_player_settings: byLeague, player_zone_periods: byLeague,
    events: sql`id = ${ids}`,
    event_players: byEvent, second_chance_declines: byEvent,
    event_zone_distances: byEvent, player_zone_evaluations: byEvent,
    lanes: byEvent, lane_loans: sql`from_event_id = ${ids} or to_event_id = ${ids}`,
    teams: byEvent, team_member_substitutions: byEvent, event_placements: byEvent,
    team_members: sql`team_id in (select id from putting_league.teams where ${byEvent})`,
    qualification_rounds: byEvent, qualification_frames: byEvent,
    bracket_stage: sql`tournament_id = ${ids}`, bracket_participant: sql`tournament_id = ${ids}`,
    bracket_group: sql`stage_id in (${stages})`, bracket_round: sql`stage_id in (${stages})`,
    bracket_match: byEvent, bracket_match_game: sql`parent_id in (${matches})`,
    match_frames: sql`${linked} or (bracket_match_id is null and id in
      (select match_frame_id from putting_league.frame_results where ${result}))`,
    // Shared hand-entered frames survive with the other events' results.
    frame_results: sql`${result} or match_frame_id in
      (select id from putting_league.match_frames where ${linked})`,
  };

  // Keep each array as JSON text through the driver to preserve numeric precision and timestamps.
  const parts: string[] = [];
  async function capture(key: string, query: SQL, lock = sql`for update`) {
    const [row] = await tx.execute<{ data: string }>(sql`
      select coalesce(json_agg(r), '[]')::text as data from (${query} ${lock}) r`);
    parts.push(`"${key}":${row.data}`);
  }
  for (const table of kind === 'event' ? eventTables : leagueTables) {
    const query = sql`select * from putting_league.${sql.identifier(table)} where ${filters[table]}`;
    // Different leagues can share hand-entered frames. Lock them in the same order.
    const order = table === 'match_frames' ? sql`order by id` : sql``;
    await capture(table, sql`${query} ${order}`);
  }
  if (kind === 'event') {
    await capture('zone_period_references', sql`select id, started_by_event_id
      from putting_league.player_zone_periods where started_by_event_id = ${ids}`, sql`for no key update`);
  }
  const rows = `{${parts.join(',')}}`;
  try {
    await tx.execute(sql`
      insert into putting_league.deletion_copies (kind, target_id, deleted_by, label, rows)
      values (${kind}, ${targetId}, ${actorId}, ${label}, ${rows}::jsonb)`);
  } catch (error) {
    // Drizzle includes the full copy in the query error, including access codes and payments.
    const cause = ((error as Error)?.cause ?? error) as { code?: string };
    const code = cause?.code;
    throw new InternalError(code && /^[0-9A-Z]{5}$/.test(code)
      ? `Failed to save deletion copy (${code})` : 'Failed to save deletion copy');
  }
}

export type Row = Record<string, unknown>;
type Rows = Record<string, Row[]> & {
  events: { id: string; league_id: string; parent_event_id: string; access_code: string; link_type: string; event_date: string; status: string }[];
  leagues: { id: string; city: string | null; name: string }[];
  league_admins: { role: string; user_id: string }[];
  zone_period_references: { id: string; started_by_event_id: string }[];
};
export const accountColumns = ['user_id', 'created_by', 'recorded_by', 'updated_by', 'started_by_user', 'resolved_by', 'score_override_by'];

export async function prerequisite(tx: Tx, kind: 'league' | 'main event', id: string) {
  const match = kind === 'league' ? sql`kind = 'league' and target_id = ${id}`
    : sql`rows -> 'events' @> ${JSON.stringify([{ id }])}::jsonb`;
  const [copy] = await tx.execute<{ id: number; label: string }>(sql`select id, label from putting_league.deletion_copies
    where ${match} order by id desc limit 1`);
  return copy ?? null;
}

export async function getDeletionCopy(tx: Tx, id: number) {
  const [copy] = await tx.execute<{ kind: 'event' | 'league'; target_id: string; label: string; rows: Rows }>(sql`
    select kind, target_id, label, rows from putting_league.deletion_copies where id = ${id}`);
  return copy;
}

export async function restoreTargetExists(tx: Tx, league: boolean, target: string) {
  const table = sql.identifier(league ? 'leagues' : 'events');
  return (await tx.execute(sql`select 1 from putting_league.${table} where id = ${target}`)).length > 0;
}

export async function leagueNameTaken(tx: Tx, name: string, city: string | null) {
  return (await tx.execute(sql`select 1 from putting_league.leagues where city = ${city} and name = ${name}`)).length > 0;
}

export function secondChances(tx: Tx, parent: string) {
  return tx.execute<{ id: string }>(sql`select id from putting_league.events where parent_event_id = ${parent}
    and link_type = 'second_chance'`);
}

export function occupiedCodes(tx: Tx, desired: string[]) {
  return tx.execute<{ id: string; access_code: string }>(sql`select id, access_code from putting_league.events
    where access_code in (select jsonb_array_elements_text(${JSON.stringify(desired)}::jsonb))`);
}

export async function missingIds(tx: Tx, ids: unknown[], kind: 'players' | 'accounts') {
  const table = kind === 'players' ? sql`public.players` : sql`app_private.user_emails`;
  const missing = await tx.execute<{ id: string }>(sql`select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb) as id
    except select id::text from ${table}`);
  return missing.map(r => r.id);
}

type Column = { tbl: string; col: string; required: boolean; has_default: boolean; pk: boolean };

export function restoreSchema(tx: Tx) {
  return tx.execute<Column>(sql`
    select t.relname as tbl, a.attname as col,
      a.attnotnull as required, a.atthasdef as has_default, a.attnum = any(k.conkey) as pk
    from pg_class t join pg_attribute a on a.attrelid = t.oid
    join pg_constraint k on k.conrelid = t.oid and k.contype = 'p'
    where t.relnamespace = 'putting_league'::regnamespace and a.attnum > 0 and not a.attisdropped`);
}

export async function prepareInsert(tx: Tx, id: number, table: typeof leagueTables[number], columns: string[],
  live: Column[], absent: string[], { accessCodes = {}, leagueName }: RestoreOptions) {
  // Read the original JSON directly so numeric values never round-trip through JS.
  const name = sql`putting_league.${sql.identifier(table)}`;
  const source = sql`jsonb_populate_recordset(null::${name},
    (select rows -> ${table}::text from putting_league.deletion_copies where id = ${id})) r`;
  let filter = sql``;
  const pk = live.filter(c => c.pk);
  const key = sql.join(pk.map(c => sql.identifier(c.col)), sql`, `);
  const frames = table === 'match_frames';
  const shared = frames ? sql`t.bracket_match_id is null and r.bracket_match_id is null` : sql`false`;
  const taken = await tx.execute(sql`select ${key}, ${shared} as shared from ${name} t join ${source} using (${key})
    ${frames ? sql`order by t.id for share of t` : sql``}`);
  const conflicts = taken.filter(r => !r.shared).length;
  if (taken.length && !conflicts)
    filter = sql`where r.id not in (${sql.join(taken.map(t => sql`${t.id}`), sql`, `)})`;
  const values = columns.map(c => {
    const field = sql`r.${sql.identifier(c)}`;
    if (table === 'events' && c === 'access_code')
      return sql`coalesce(${JSON.stringify(accessCodes)}::jsonb ->> r.id::text, r.access_code)`;
    if (table === 'leagues' && c === 'name' && leagueName !== undefined) return sql`${leagueName}`;
    if (accountColumns.includes(c) && absent.length) {
      const missingUser = sql`${field}::text in (select jsonb_array_elements_text(${JSON.stringify(absent)}::jsonb))`;
      if (table === 'league_admins') filter = sql`where not (${missingUser})`;
      else return sql`case when ${missingUser} then null else ${field} end`;
    }
    return field;
  });
  const insert = sql`insert into ${name} (${sql.join(columns.map(c => sql.identifier(c)), sql`, `)})
    select ${sql.join(values, sql`, `)} from ${source} ${filter}`;
  return { conflicts, shared: taken.length - conflicts, execute: async () => (await tx.execute(insert)).count };
}

export async function restoreZoneReferences(tx: Tx, leagueId: string, refs: Rows['zone_period_references']) {
  const updated = await tx.execute(sql`update putting_league.player_zone_periods p
    set started_by_event_id = r.started_by_event_id
    from jsonb_to_recordset(${JSON.stringify(refs)}::jsonb) r(id uuid, started_by_event_id uuid)
    where p.id = r.id and p.league_id = ${leagueId} and p.started_by_event_id is null`);
  return updated.count;
}
