import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';

const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
const migration = readFileSync('supabase/migrations/202612240000000_one_league_owner.sql', 'utf8');

afterAll(() => admin.end());

it.each(['live', 'newest', 'older'])('rejects multiple owners in a %s league record', async source => {
  const league = randomUUID();
  const schema = 'owners_' + league.replaceAll('-', '');
  const copy = source === 'older' ? 1 : 2;
  const record = source === 'live' ? league : `${league} deletion copy ${copy}`;
  await expect(admin.begin(async tx => {
    await tx.unsafe(`
      CREATE SCHEMA ${schema};
      SET LOCAL search_path = ${schema}, public;
      CREATE TABLE league_admins (league_id uuid, role text);
      CREATE TABLE deletion_copies (id integer, target_id uuid, kind text, rows jsonb);
    `);
    if (source === 'live') {
      await tx`insert into league_admins values (${league}, 'owner'), (${league}, 'owner')`;
    } else {
      await tx`insert into deletion_copies values
        (1, ${league}, 'league', '{"league_admins":[{"role":"owner"}]}'),
        (2, ${league}, 'league', '{"league_admins":[{"role":"owner"}]}')`;
      await tx`update deletion_copies set rows = '{"league_admins":[{"role":"owner"},{"role":"owner"}]}'
        where id = ${copy}`;
    }
    await tx.unsafe(migration.replaceAll('putting_league.', schema + '.'));
    throw new Error('Migration accepted multiple owners');
  })).rejects.toThrow(`League ${record} has multiple owners`);
});
