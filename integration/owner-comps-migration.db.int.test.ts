import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';

it('covers current owners and the latest owners of missing leagues, then archives coverage and its audit rows on rollback', async () => {
  const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
  // Exercise the actual scripts on isolated tables without taking DDL locks on other suites.
  const schema = 'comps_' + randomUUID().replaceAll('-', '');
  const file = '202612240000002_owner_comps';
  const script = (path: string) => readFileSync(path, 'utf8')
    .replaceAll('putting_league.', schema + '.')
    .replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '');
  const rollback = new Error('rollback test schema');
  try {
    await expect(admin.begin(async tx => {
      await tx.unsafe(`
        CREATE SCHEMA ${schema};
        SET LOCAL search_path = ${schema}, public;
        CREATE TABLE leagues (id uuid PRIMARY KEY);
        CREATE TABLE league_admins (league_id uuid, user_id uuid, role text);
        CREATE TABLE deletion_copies (id serial, kind text, target_id uuid, rows jsonb);
        CREATE TABLE site_admin_audit (LIKE putting_league.site_admin_audit INCLUDING ALL);
      `);
      const [current, other, restored, empty, deleted] = Array.from({ length: 5 }, () => randomUUID());
      const [owner, successor, former, missing] = Array.from({ length: 4 }, () => randomUUID());
      await tx`insert into leagues values (${current}), (${other}), (${restored}), (${empty})`;
      await tx`insert into league_admins values
        (${current}, ${owner}, 'owner'), (${other}, ${owner}, 'owner'),
        (${restored}, ${successor}, 'owner'), (${empty}, ${former}, 'admin')`;
      const copy = (user_id: string, role = 'owner') => tx.json({ league_admins: [{ user_id, role }] });
      await tx`insert into deletion_copies (kind, target_id, rows) values
        ('league', ${restored}, ${copy(former)}),
        ('league', ${deleted}, ${copy(former)}),
        ('league', ${deleted}, ${copy(missing)}),
        ('league', gen_random_uuid(), ${copy(former, 'admin')}),
        ('event', gen_random_uuid(), ${copy(former)})`;
      await tx.unsafe(script('supabase/migrations/' + file + '.sql'));
      const comps = await tx`select owner_id, covered_through, granted_by from owner_comps`;
      expect(comps).toHaveLength(3);
      expect(comps).toEqual(expect.arrayContaining([owner, successor, missing].map(owner_id =>
        ({ owner_id, covered_through: null, granted_by: null }))));

      await tx`insert into site_admin_audit (action, actor_id, target_id, reason, changed_fields) values
        ('set_owner_coverage', gen_random_uuid(), ${owner}, 'coverage', '{coverage}'),
        ('remove_owner_coverage', gen_random_uuid(), ${owner}, 'coverage', '{coverage}'),
        ('verify_league_history', gen_random_uuid(), ${current}, 'correction', '{history_verified}')`;
      await tx.unsafe(script('supabase/rollbacks/' + file + '.down.sql'));
      expect(await tx`select action from site_admin_audit`).toEqual([{ action: 'verify_league_history' }]);
      expect(await tx`select to_regclass('owner_comps') as comps`).toEqual([{ comps: null }]);
      const [{ archive }] = await tx`select 'site_admin_archive_' || txid_current() as archive`;
      expect(await tx`select action from ${tx(archive)}.site_admin_audit order by action`)
        .toEqual([{ action: 'remove_owner_coverage' }, { action: 'set_owner_coverage' }]);
      expect(await tx`select * from ${tx(archive)}.owner_comps`).toHaveLength(3);
      const [check] = await tx`select pg_get_constraintdef(oid) as definition from pg_constraint
        where conrelid = 'site_admin_audit'::regclass and conname = 'site_admin_audit_valid'`;
      expect(check.definition).not.toContain('coverage}');
      expect(check.definition).toContain('dismiss_player_report');
      throw rollback;
    })).rejects.toBe(rollback);
  } finally {
    await admin.end();
  }
});
