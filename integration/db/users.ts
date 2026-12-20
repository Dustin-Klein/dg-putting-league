/**
 * Auth users for integration tests. app_server can't write auth.users, so these
 * use the local `postgres` superuser and commit; delete them in `afterAll`.
 */
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';

const ADMIN_URL =
  process.env.TEST_ADMIN_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

export interface TestUsers {
  create(email?: string): Promise<{ id: string; email: string }>;
  /** A confirmed user who can sign in through the Auth API. */
  createWithPassword(password: string): Promise<{ id: string; email: string }>;
  cleanup(): Promise<void>;
}

export function testUsers(): TestUsers {
  const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => {} });
  const ids: string[] = [];

  async function create(email = `it-${randomUUID()}@example.test`) {
    const id = randomUUID();
    await admin`
      insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
      values (${id}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
              ${email}, now(), now())`;
    ids.push(id);
    return { id, email };
  }

  return {
    create,
    async createWithPassword(password) {
      const user = await create();
      // Supabase Auth fails to load a user whose token columns are NULL.
      await admin`
        update auth.users
        set encrypted_password = extensions.crypt(${password}, extensions.gen_salt('bf')),
            email_confirmed_at = now(),
            confirmation_token = '', recovery_token = '',
            email_change = '', email_change_token_new = ''
        where id = ${user.id}`;
      return user;
    },
    async cleanup() {
      try {
        if (ids.length > 0) await admin`delete from auth.users where id in ${admin(ids)}`;
      } finally {
        await admin.end();
      }
    },
  };
}
