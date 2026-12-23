import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import {
  findBySessionId, findBySubscriptionId, getOpenSubscription, insertSubscription,
  listOwnerSubscriptions, saveSubscription,
} from '@/lib/repositories/billing-repository.db';
import { closeDb, createTestDb } from './db/harness';
import { testUsers } from './db/users';

const db = createTestDb();
const admin = postgres(process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  { onnotice: () => {} });
const users = testUsers();
let owner: string;

beforeAll(async () => { owner = (await users.create()).id; });
afterAll(async () => {
  await admin`delete from putting_league.owner_subscriptions where owner_id = ${owner}`;
  await users.cleanup();
  await Promise.all([admin.end(), closeDb(db)]);
});

it('protects open accounts and keeps closed history through replacement and deletion', async () => {
  const checkout = { owner_id: owner, stripe_price_id: 'price', stripe_session_id: randomUUID() };
  const first = await insertSubscription(db, checkout);
  const next = { ...checkout, stripe_session_id: randomUUID() };
  await expect(insertSubscription(db, next)).rejects.toMatchObject({ cause: { code: '23505' } });
  await expect(admin`delete from auth.users where id = ${owner}`).rejects.toMatchObject({ code: '23503' });

  const paid = { ...first, stripe_customer_id: 'cus', stripe_subscription_id: randomUUID(),
    paid_through: '2027-01-01', status: 'active' };
  const active = await saveSubscription(db, first, paid);
  expect(active).toEqual({ ...paid, version: 1 });
  expect(await saveSubscription(db, first, first)).toBeNull();
  expect(await findBySubscriptionId(db, paid.stripe_subscription_id)).toEqual(active);
  const closed = await saveSubscription(db, active!, { ...first, status: 'canceled',
    closed_at: new Date().toISOString(), paid_through: '2026-12-01' });
  expect(closed).toMatchObject({ paid_through: paid.paid_through, open_owner_id: null, version: 2 });
  expect(await getOpenSubscription(db, owner)).toBeNull();
  const second = await insertSubscription(db, next);
  expect(await getOpenSubscription(db, owner)).toEqual(second);
  expect(await saveSubscription(db, closed!, { ...first, status: 'canceled',
    stripe_customer_id: 'other', stripe_subscription_id: 'other' })).toEqual({ ...closed, version: 3 });
  await saveSubscription(db, second, { ...second, status: 'expired', closed_at: new Date().toISOString() });
  await admin`delete from auth.users where id = ${owner}`;
  expect(await findBySessionId(db, first.stripe_session_id)).toEqual({ ...closed, version: 3 });
  expect(await listOwnerSubscriptions(db, owner)).toHaveLength(2);
});

it.each(['insert', 'rollback'])('serializes rollback with a concurrent insert, %s first', async first => {
  const schema = 'billing_' + randomUUID().replaceAll('-', '');
  const file = '202612240000003_owner_subscriptions';
  const script = (path: string) => readFileSync(path, 'utf8').replaceAll('putting_league.', schema + '.')
    .replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '');
  const rollback = script('supabase/rollbacks/' + file + '.down.sql');
  const { id } = await users.create();
  const insert = `insert into ${schema}.owner_subscriptions (owner_id, stripe_session_id, stripe_price_id)
    values ('${id}', 'open', 'price')`;
  let archive = '';
  try {
    await admin`create schema ${admin(schema)}`;
    await admin.unsafe(script('supabase/migrations/' + file + '.sql'));
    await admin`insert into ${admin(schema)}.owner_subscriptions
      (owner_id, stripe_session_id, stripe_price_id, stripe_subscription_id, closed_at)
      values (${id}, 'closed', 'price', 'sub', now())`;
    const [leading, waiting] = first === 'insert' ? [insert, rollback] : [rollback, insert];
    let result: Promise<unknown>;
    await admin.begin(async tx => {
      await tx.unsafe(leading);
      archive = (await tx`select 'owner_subscriptions_archive_' || txid_current() as name`)[0].name;
      result = admin.begin(other => other.unsafe(waiting)).catch(error => error);
      const deadline = Date.now() + 3000;
      while (!(await tx`select from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))`).length) {
        if (Date.now() > deadline) throw new Error('Second transaction did not block');
      }
    });
    if (first === 'insert') {
      expect(await result!).toMatchObject({ message: 'Cannot archive open owner subscriptions' });
      expect(await admin`select stripe_session_id from ${admin(schema)}.owner_subscriptions where closed_at is null`)
        .toEqual([{ stripe_session_id: 'open' }]);
    } else {
      expect(await result!).toMatchObject({ code: '42P01' });
      expect(await admin`select stripe_subscription_id from ${admin(archive)}.owner_subscriptions`)
        .toEqual([{ stripe_subscription_id: 'sub' }]);
      for (const role of ['anon', 'authenticated', 'app_server']) {
        expect(await admin`select has_schema_privilege(${role}, ${archive}, 'USAGE') as usage,
          has_table_privilege(${role}, ${archive + '.owner_subscriptions'}, 'SELECT, INSERT, UPDATE, DELETE') as access`)
          .toEqual([{ usage: false, access: false }]);
      }
    }
  } finally {
    await admin`drop schema if exists ${admin(schema)} cascade`;
    if (archive) await admin`drop schema if exists ${admin(archive)} cascade`;
  }
});
