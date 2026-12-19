import 'server-only';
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
  'events', 'event_players', 'event_zone_distances', 'player_zone_evaluations',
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
    event_players: byEvent, event_zone_distances: byEvent, player_zone_evaluations: byEvent,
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
