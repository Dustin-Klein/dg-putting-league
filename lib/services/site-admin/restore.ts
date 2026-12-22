import 'server-only';
import { lockEvents, lockLeagueHandicap, type Tx } from '@/lib/db/tx';
import { BadRequestError, ConflictError, InternalError, NotFoundError } from '@/lib/errors';
import { setFreeNightsReleased } from '@/lib/repositories/billing-repository.db';
import * as repo from '@/lib/repositories/deletion-copy-repository.db';
import { lockEventRows } from '@/lib/repositories/event-repository.db';
import type { RestoreConflict, Restored, RestoreOptions } from '@/lib/types/deletion-copy';

type Result = Restored & { changedFields: ('name' | 'access_code')[]; report: string[] };

// No authorization here. Call only inside siteWrite or from the privileged recovery command.
export async function restoreCopyTx(tx: Tx, id: number, options: RestoreOptions = {}): Promise<Result> {
  try {
    return await recover(tx, id, options);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof BadRequestError || error instanceof ConflictError) throw error;
    // Drizzle includes query parameters in the message. Never retain the original cause.
    const pg = ((error as Error)?.cause ?? error) as { code?: string; constraint_name?: string };
    if (pg?.code === '23505' && ['events_access_code_key', 'leagues_name_city_key',
      'events_one_second_chance_per_parent'].includes(pg.constraint_name ?? ''))
      throw new ConflictError('Something changed. Try again.');
    throw new InternalError(['Restore failed', pg?.code, pg?.constraint_name].filter(Boolean).join(' '));
  }
}

function incompatible(detail: string): never {
  throw new ConflictError('Incompatible copy', [{ kind: 'incompatible', detail }]);
}

async function recover(tx: Tx, id: number, options: RestoreOptions): Promise<Result> {
  const { accessCodes = {}, leagueName } = options;
  const report: string[] = [];
  const changedFields: Result['changedFields'] = [];
  const copy = await repo.getDeletionCopy(tx, id);
  if (!copy) throw new NotFoundError('Copy not found');
  const { rows, target_id: target } = copy;
  const league = copy.kind === 'league';
  const tables = league ? repo.leagueTables : repo.eventTables;
  const keys: readonly string[] = league ? tables : [...tables, 'zone_period_references'];
  const unknown = Object.keys(rows).filter(key => !keys.includes(key));
  if (unknown.length) incompatible(`Unknown copy keys: ${unknown.join(', ')}`);
  for (const table of tables) {
    if (table === 'events' || table === 'leagues' || Object.hasOwn(rows, table)) continue;
    rows[table] = [];
    report.push(`${table} is newer than this copy, treating as empty`);
  }
  if (keys.some(key => !Array.isArray(rows[key])) ||
      (league ? rows.leagues.length !== 1 || rows.leagues[0].id !== target : !rows.events.some(e => e.id === target))) {
    incompatible('Incomplete or incompatible copy');
  }
  const leagueId = league ? target : rows.events[0].league_id;
  if (rows.events.some(e => e.league_id !== leagueId)) incompatible('Inconsistent event league');
  const ids = rows.events.map(e => e.id);
  if (!league && rows.zone_period_references.some(r => !ids.includes(r.started_by_event_id)))
    incompatible('Inconsistent zone references');
  if (!league && leagueName !== undefined) throw new BadRequestError('A new name requires a league copy');
  if (Object.keys(accessCodes).some(key => !ids.includes(key)))
    throw new BadRequestError('Event does not belong to this copy');
  const parents = rows.events.map(e => e.parent_event_id).filter(Boolean);
  await lockEvents(tx, [...ids, ...parents]);
  const locked = await lockEventRows(tx, parents);
  await lockLeagueHandicap(tx, leagueId);

  if (await repo.restoreTargetExists(tx, league, target))
    throw new ConflictError('Already restored or id already taken');
  const problems: RestoreConflict[] = [];
  if (league) {
    const [{ city, name }] = rows.leagues;
    if (leagueName !== undefined && leagueName !== name) changedFields.push('name');
    if (await repo.leagueNameTaken(tx, leagueName ?? name, city))
      problems.push({ kind: 'league_name_taken', name: leagueName ?? name, city });
  } else if (!await repo.restoreTargetExists(tx, true, leagueId)) {
    problems.push({ kind: 'league_missing', copy: await repo.prerequisite(tx, 'league', leagueId) });
  }
  for (const parent of new Set(parents)) {
    if (!ids.includes(parent) && !locked.some(e => e.id === parent && e.league_id === leagueId))
      problems.push({ kind: 'main_event_missing', copy: await repo.prerequisite(tx, 'main event', parent) });
    if (!rows.events.some(e => e.parent_event_id === parent && e.link_type === 'second_chance')) continue;
    if ((await repo.secondChances(tx, parent)).some(e => !ids.includes(e.id)))
      problems.push({ kind: 'second_chance_replaced', leagueId });
  }
  const desired = rows.events.map(e => accessCodes[e.id] ?? e.access_code);
  if (desired.some((code, i) => code !== rows.events[i].access_code)) changedFields.push('access_code');
  const occupied = await repo.occupiedCodes(tx, desired);
  desired.forEach((code, i) => {
    const event = rows.events[i];
    if (occupied.some(e => e.access_code === code && !ids.includes(e.id)) ||
        (Object.hasOwn(accessCodes, event.id) && desired.indexOf(code) !== desired.lastIndexOf(code))) {
      const label = [event.event_date, event.link_type?.replaceAll('_', ' ')].filter(Boolean).join(' · ');
      problems.push({ kind: 'access_code_taken', eventId: event.id, label });
    }
  });

  const all = tables.flatMap<repo.Row>(table => rows[table]);
  const players = all.flatMap(r => [r.player_id, r.out_player_id]).filter(Boolean);
  const playerIds = await repo.missingIds(tx, players, 'players');
  if (playerIds.length) problems.push({ kind: 'players_missing', playerIds });
  const accounts = all.flatMap(r => repo.accountColumns.map(c => r[c])).filter(Boolean);
  const absent = await repo.missingIds(tx, accounts, 'accounts');
  const schema = await repo.restoreSchema(tx);
  const inserts = new Map<string, () => Promise<number>>();
  const problem = (detail: string) => problems.push({ kind: 'incompatible', detail });
  for (const table of tables) {
    const data: repo.Row[] = rows[table];
    if (!data.length) continue;
    const columns = Object.keys(data[0]);
    if (data.some(r => Object.keys(r).length !== columns.length || columns.some(c => !Object.hasOwn(r, c))))
      problem(`Inconsistent columns in ${table}`);
    const live = schema.filter(c => c.tbl === table);
    for (const c of live) {
      if (columns.includes(c.col)) continue;
      if (c.pk || (c.required && !c.has_default)) problem(`No default for required column ${table}.${c.col}`);
      else report.push(`${table}.${c.col} is newer than this copy, ${c.has_default ? 'using its default' : 'restoring as NULL'}`);
    }
    const removed = columns.filter(c => !live.some(l => l.col === c));
    if (removed.length) {
      problem(`Removed columns in ${table}: ${removed.join(', ')}`);
      continue;
    }

    for (const c of columns.filter(col => repo.accountColumns.includes(col))) {
      for (const user of absent) {
        const count = data.filter(r => r[c] === user).length;
        if (count) report.push(`${table === 'league_admins' ? 'Skipped admin' : 'Cleared'} ${table}.${c} for missing user ${user}: ${count}`);
      }
    }
    const insert = await repo.prepareInsert(tx, id, table, columns, live, absent, options);
    if (insert.conflicts) problem(`${table}: ${insert.conflicts} ids already taken`);
    if (insert.shared) report.push(`Skipped shared match frames: ${insert.shared}`);
    inserts.set(table, insert.execute);
  }
  if (problems.length) throw new ConflictError('Cannot restore this copy', problems);
  for (const table of tables) {
    const insert = inserts.get(table);
    report.push(`${table}: ${insert ? await insert() : 0}`);
  }
  await setFreeNightsReleased(tx, ids, false);
  if (!league) {
    const refs = rows.zone_period_references;
    const updated = await repo.restoreZoneReferences(tx, leagueId, refs);
    report.push(`Zone references restored: ${updated}, skipped: ${refs.length - updated}`);
  }
  const ownerless = league && !rows.league_admins.some(r => r.role === 'owner' && !absent.includes(r.user_id));
  if (ownerless) report.push('Warning: league has no owner');
  const adminsSkipped = league ? rows.league_admins.filter(r => absent.includes(r.user_id)).length : 0;
  const lendLanes = !league && rows.events.some(e => e.link_type === 'second_chance' && e.status !== 'completed');
  return { kind: copy.kind, targetId: target, label: copy.label, adminsSkipped, ownerless, lendLanes, changedFields, report };
}
