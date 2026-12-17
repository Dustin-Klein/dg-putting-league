import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';

it('backfills distinct played leagues or all leagues, then restores legacy settings and audit rules', async () => {
  const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
  // Exercise the actual scripts on isolated tables without taking DDL locks on other suites.
  const schema = 'records_' + randomUUID().replaceAll('-', '');
  const file = '202612170000000_multi_league_records';
  const script = (path: string) => readFileSync(path, 'utf8')
    .replaceAll('putting_league.', schema + '.')
    .replaceAll('public.players', schema + '.players')
    .replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '');
  const rollback = new Error('rollback test schema');
  try {
    await expect(admin.begin(async tx => {
      await tx.unsafe(`
        CREATE SCHEMA ${schema};
        SET LOCAL search_path = ${schema}, public;
        CREATE TYPE pool_type AS ENUM ('A','B');
        CREATE TABLE leagues (id uuid PRIMARY KEY);
        CREATE TABLE players (id uuid PRIMARY KEY);
        CREATE TABLE player_profiles (player_id uuid PRIMARY KEY, default_pool pool_type);
        CREATE TABLE events (id uuid, league_id uuid);
        CREATE TABLE event_players (event_id uuid, player_id uuid, created_at timestamptz DEFAULT now());
        CREATE TABLE site_admin_audit (LIKE putting_league.site_admin_audit INCLUDING ALL);
      `);
      const [a, b, c, player, idle, unset] = Array.from({ length: 6 }, () => randomUUID());
      await tx`insert into leagues values (${a}), (${b}), (${c})`;
      await tx`insert into players values (${player}), (${idle}), (${unset})`;
      await tx`insert into player_profiles values (${player}, 'A'), (${idle}, 'B'), (${unset}, null)`;
      await tx`insert into events select gen_random_uuid(), id from leagues cross join generate_series(1,2) where id <> ${c}`;
      await tx`insert into event_players select id, ${player} from events`;
      await tx.unsafe(script('supabase/migrations/' + file + '.sql'));
      const rows = await tx`select league_id, player_id, default_pool from league_player_settings`;
      expect(rows).toHaveLength(5);
      expect(rows).toEqual(expect.arrayContaining([
        ...[a,b].map(league_id => ({ league_id, player_id: player, default_pool: 'A' })),
        ...[a,b,c].map(league_id => ({ league_id, player_id: idle, default_pool: 'B' })),
      ]));
      const newcomer = randomUUID();
      await tx`insert into players values (${newcomer})`;
      await tx`update league_player_settings set default_pool = 'B' where player_id = ${player}`;
      await tx`insert into league_player_settings (league_id, player_id, default_pool, updated_at) values
        (${a}, ${newcomer}, 'A', now() - interval '1 day'),
        (${b}, ${newcomer}, 'B', now()),
        (${a}, ${unset}, 'A', now()),
        (${b}, ${unset}, 'B', now() - interval '1 day')`;
      await tx`insert into event_players
        select id, ${unset}, case when league_id = ${b} then now() else now() - interval '1 day' end
        from events`;
      await tx`insert into site_admin_audit(action, actor_id, target_id, reason, changed_fields)
        values ('verify_league_history', gen_random_uuid(), ${a}, 'correction', '{history_verified}')`;
      await tx.unsafe(script('supabase/rollbacks/' + file + '.down.sql'));
      expect(await tx`select * from site_admin_audit`).toHaveLength(0);
      expect(await tx`select default_pool from player_profiles where player_id = ${player}`).toEqual([{ default_pool: 'A' }]);
      expect(await tx`select default_pool from player_profiles where player_id = ${newcomer}`).toEqual([{ default_pool: 'B' }]);
      expect(await tx`select default_pool from player_profiles where player_id = ${unset}`).toEqual([{ default_pool: 'B' }]);
      expect(await tx`select to_regclass('league_player_settings') as settings`).toEqual([{ settings: null }]);
      expect((await tx`select * from leagues`)[0]).not.toHaveProperty('history_verified');
      const [check] = await tx`select pg_get_constraintdef(oid) as definition from pg_constraint
        where conrelid = 'site_admin_audit'::regclass and conname = 'site_admin_audit_valid'`;
      expect(check.definition).not.toContain('verify_league_history');
      throw rollback;
    })).rejects.toBe(rollback);
  } finally {
    await admin.end();
  }
});
