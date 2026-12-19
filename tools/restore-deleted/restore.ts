import { sql, type SQL } from 'drizzle-orm';
import { lockEvents, lockLeagueHandicap, withTransaction, type Executor, type Tx } from '@/lib/db/tx';
import { eventTables, leagueTables } from '@/lib/repositories/deletion-copy-repository.db';
import { lockEventRows } from '@/lib/repositories/event-repository.db';

export class Refusal extends Error {}
export type Options = { apply?: boolean; codes?: Map<string, string>; leagueName?: string };
type Row = Record<string, unknown>;
type Rows = Record<string, Row[]> & {
  events: { id: string; league_id: string; parent_event_id: string; access_code: string; link_type: string }[];
  leagues: { id: string; city: string; name: string }[];
  league_admins: { role: string; user_id: string }[];
  zone_period_references: { id: string; started_by_event_id: string }[];
};
const accountColumns = ['user_id', 'created_by', 'recorded_by', 'updated_by', 'started_by_user', 'resolved_by', 'score_override_by'];

export async function restore(db: Executor, id: number, options: Options = {}) {
  const report: string[] = [];
  const rollback = new Error();
  try {
    await withTransaction(db, async tx => {
      await recover(tx, id, options, report);
      if (!options.apply) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  return report;
}

async function prerequisite(tx: Tx, kind: 'league' | 'main event', id: string) {
  const match = kind === 'league' ? sql`kind = 'league' and target_id = ${id}`
    : sql`rows -> 'events' @> ${JSON.stringify([{ id }])}::jsonb`;
  const [copy] = await tx.execute(sql`select id, label from putting_league.deletion_copies
    where ${match} order by id desc limit 1`);
  return `Restore ${kind} ${id} first (${copy ? `copy #${copy.id} ${copy.label}` : 'no copy exists'})`;
}

async function recover(tx: Tx, id: number, { codes = new Map(), leagueName }: Options, report: string[]) {
  const [copy] = await tx.execute<{ kind: string; target_id: string; rows: Rows }>(sql`
    select kind, target_id, rows from putting_league.deletion_copies where id = ${id}`);
  if (!copy) throw new Refusal('Copy not found');
  const { rows, target_id: target } = copy;
  const league = copy.kind === 'league';
  const tables = league ? leagueTables : eventTables;
  const keys: readonly string[] = league ? tables : [...tables, 'zone_period_references'];
  const unknown = Object.keys(rows).filter(key => !keys.includes(key));
  if (unknown.length) throw new Refusal(`Unknown copy keys: ${unknown.join(', ')}`);
  for (const table of tables) {
    if (table === 'events' || table === 'leagues' || Object.hasOwn(rows, table)) continue;
    rows[table] = [];
    report.push(`${table} is newer than this copy, treating as empty`);
  }
  if (keys.some(key => !Array.isArray(rows[key])) ||
      (league ? rows.leagues.length !== 1 || rows.leagues[0].id !== target : !rows.events.some(e => e.id === target))) {
    throw new Refusal('Incomplete or incompatible copy');
  }
  const leagueId = league ? target : rows.events[0].league_id;
  if (rows.events.some(e => e.league_id !== leagueId)) throw new Refusal('Inconsistent event league');
  const ids = rows.events.map(e => e.id);
  if (!league && rows.zone_period_references.some(r => !ids.includes(r.started_by_event_id)))
    throw new Refusal('Inconsistent zone references');
  const parents = rows.events.map(e => e.parent_event_id).filter(Boolean);
  await lockEvents(tx, [...ids, ...parents]);
  const locked = await lockEventRows(tx, parents);
  await lockLeagueHandicap(tx, leagueId);

  const targetTable = sql.identifier(league ? 'leagues' : 'events');
  if ((await tx.execute(sql`select 1 from putting_league.${targetTable} where id = ${target}`)).length)
    throw new Refusal(`${copy.kind} ${target} already restored or id already taken`);
  const problems: string[] = [];
  if (league) {
    const [{ city, name }] = rows.leagues;
    if ((await tx.execute(sql`select 1 from putting_league.leagues where city = ${city}
        and name = ${leagueName ?? name} and id <> ${target}`)).length) {
      problems.push('League name and city taken. Use --league-name "New name"');
    }
  } else {
    if (leagueName !== undefined) problems.push('--league-name requires a league copy');
    if (!(await tx.execute(sql`select 1 from putting_league.leagues where id = ${leagueId}`)).length)
      problems.push(await prerequisite(tx, 'league', leagueId));
  }
  for (const parent of parents) {
    if (!ids.includes(parent) && !locked.some(e => e.id === parent && e.league_id === leagueId))
      problems.push(await prerequisite(tx, 'main event', parent));
    if (!rows.events.some(e => e.parent_event_id === parent && e.link_type === 'second_chance')) continue;
    if ((await tx.execute(sql`select id from putting_league.events where parent_event_id = ${parent}
        and link_type = 'second_chance'`)).some(e => !ids.includes(String(e.id))))
      problems.push(`Delete the replacement second chance for ${parent} first`);
  }
  const originals = rows.events.map(e => e.access_code);
  if ([...codes.keys()].some(code => !originals.includes(code))) problems.push('Unknown --access-code source');
  const desired = originals.map(code => codes.get(code) ?? code);
  const occupied = await tx.execute<{ id: string; access_code: string }>(sql`select id, access_code from putting_league.events
    where access_code in (select jsonb_array_elements_text(${JSON.stringify(desired)}::jsonb))`);
  desired.forEach((code, i) => {
    if (occupied.some(e => e.access_code === code && !ids.includes(String(e.id))) || (codes.has(originals[i]) && desired.indexOf(code) !== desired.lastIndexOf(code)))
      problems.push(`Access code taken. Use --access-code ${originals[i]}=NEW`);
  });

  const all: Row[] = tables.flatMap<Row>(table => rows[table]);
  const players = all.flatMap(r => [r.player_id, r.out_player_id]).filter(Boolean);
  const missing = await tx.execute(sql`select jsonb_array_elements_text(${JSON.stringify(players)}::jsonb) as id
    except select id::text from public.players`);
  for (const player of missing) problems.push(`Missing player ${player.id}`);
  const accounts = all.flatMap(r => accountColumns.map(c => r[c])).filter(Boolean);
  const gone = await tx.execute<{ id: string }>(sql`select jsonb_array_elements_text(${JSON.stringify(accounts)}::jsonb) as id
    except select id::text from app_private.user_emails`);
  const absent = gone.map(r => r.id);
  const schema = await tx.execute<{ tbl: string; col: string; required: boolean; has_default: boolean; pk: boolean }>(sql`
    select t.relname as tbl, a.attname as col,
      a.attnotnull as required, a.atthasdef as has_default, a.attnum = any(k.conkey) as pk
    from pg_class t join pg_attribute a on a.attrelid = t.oid
    join pg_constraint k on k.conrelid = t.oid and k.contype = 'p'
    where t.relnamespace = 'putting_league'::regnamespace and a.attnum > 0 and not a.attisdropped`);
  const inserts = new Map<string, SQL>();
  for (const table of tables) {
    const data: Row[] = rows[table];
    if (!data.length) continue;
    const columns = Object.keys(data[0]);
    if (data.some(r => Object.keys(r).length !== columns.length || columns.some(c => !Object.hasOwn(r, c))))
      throw new Refusal(`Inconsistent columns in ${table}`);
    const live = schema.filter(c => c.tbl === table);
    for (const c of live) {
      if (columns.includes(c.col)) continue;
      if (c.pk || (c.required && !c.has_default)) problems.push(`No default for required column ${table}.${c.col}`);
      else report.push(`${table}.${c.col} is newer than this copy, ${c.has_default ? 'using its default' : 'restoring as NULL'}`);
    }
    const removed = columns.filter(c => !live.some(l => l.col === c));
    if (removed.length) {
      problems.push(`Removed columns in ${table}: ${removed.join(', ')}`);
      continue;
    }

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
    const conflicts = taken.filter(r => !r.shared);
    if (conflicts.length) {
      const examples = conflicts.slice(0, 3).map(row => pk.map(c => row[c.col]).join(', '));
      problems.push(`${table}: ${conflicts.length} ids already taken (${examples.join('; ')})`);
    } else if (taken.length) {
      report.push(`Skipped shared match frames: ${taken.length}`);
      filter = sql`where r.id not in (${sql.join(taken.map(t => sql`${t.id}`), sql`, `)})`;
    }
    const values = columns.map(c => {
      const field = sql`r.${sql.identifier(c)}`;
      if (table === 'events' && c === 'access_code')
        return sql`coalesce(${JSON.stringify(Object.fromEntries(codes))}::jsonb ->> r.access_code, r.access_code)`;
      if (table === 'leagues' && c === 'name' && leagueName) return sql`${leagueName}`;
      if (accountColumns.includes(c) && absent.length) {
        for (const user of absent) {
          const count = data.filter(r => r[c] === user).length;
          if (count) report.push(`${table === 'league_admins' ? 'Skipped admin' : 'Cleared'} ${table}.${c} for missing user ${user}: ${count}`);
        }
        const missingUser = sql`${field}::text in (select jsonb_array_elements_text(${JSON.stringify(absent)}::jsonb))`;
        if (table === 'league_admins') filter = sql`where not (${missingUser})`;
        else return sql`case when ${missingUser} then null else ${field} end`;
      }
      return field;
    });
    inserts.set(table, sql`insert into ${name} (${sql.join(columns.map(c => sql.identifier(c)), sql`, `)})
      select ${sql.join(values, sql`, `)} from ${source} ${filter}`);
  }
  if (problems.length) throw new Refusal(problems.join('\n'));
  for (const table of tables) {
    const insert = inserts.get(table);
    report.push(`${table}: ${insert ? (await tx.execute(insert)).count : 0}`);
  }
  if (!league) {
    const refs = rows.zone_period_references;
    const updated = await tx.execute(sql`update putting_league.player_zone_periods p
      set started_by_event_id = r.started_by_event_id
      from jsonb_to_recordset(${JSON.stringify(refs)}::jsonb) r(id uuid, started_by_event_id uuid)
      where p.id = r.id and p.league_id = ${leagueId} and p.started_by_event_id is null`);
    report.push(`Zone references restored: ${updated.count}, skipped: ${refs.length - updated.count}`);
  }
  if (league && !rows.league_admins.some(r => r.role === 'owner' && !absent.includes(r.user_id)))
    report.push('Warning: league has no owner');
}
