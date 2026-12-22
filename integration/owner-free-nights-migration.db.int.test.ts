import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';

it('archives used and released free nights privately on rollback', async () => {
  const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
  const schema = 'nights_' + randomUUID().replaceAll('-', '');
  const file = '202612240000001_owner_free_nights';
  const script = (path: string) => readFileSync(path, 'utf8')
    .replaceAll('putting_league.', schema + '.')
    .replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '');
  const rollback = new Error('rollback test schema');
  try {
    await expect(admin.begin(async tx => {
      await tx`create schema ${tx(schema)}`;
      await tx.unsafe(script('supabase/migrations/' + file + '.sql'));
      const owner = randomUUID();
      await tx`insert into ${tx(schema)}.owner_free_nights (event_id, owner_id, released_at)
        values (gen_random_uuid(), ${owner}, null), (gen_random_uuid(), ${owner}, clock_timestamp())`;
      const nights = await tx`select * from ${tx(schema)}.owner_free_nights order by event_id`;
      await tx.unsafe(script('supabase/rollbacks/' + file + '.down.sql'));
      expect(await tx`select to_regclass(${schema + '.owner_free_nights'}) as nights`).toEqual([{ nights: null }]);
      const [{ archive }] = await tx`select 'owner_free_nights_archive_' || txid_current() as archive`;
      expect(await tx`select * from ${tx(archive)}.owner_free_nights order by event_id`).toEqual(nights);
      for (const role of ['anon', 'authenticated', 'app_server']) {
        expect(await tx`select has_schema_privilege(${role}, ${archive}, 'USAGE') as usage,
          has_table_privilege(${role}, ${archive + '.owner_free_nights'}, 'SELECT, INSERT, UPDATE, DELETE') as access`)
          .toEqual([{ usage: false, access: false }]);
      }
      throw rollback;
    })).rejects.toBe(rollback);
  } finally {
    await admin.end();
  }
});
