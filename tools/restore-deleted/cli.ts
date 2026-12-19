import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { Db } from '@/lib/db/tx';
import { ACCESS_CODE_MIN_LENGTH, normalizeAccessCode } from '@/lib/utils/access-code';
import { Refusal, restore } from './restore';

const usage = 'npm run restore:deleted -- [ID [--access-code old=new]... [--league-name "New name"] [--apply]]';

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      apply: { type: 'boolean' },
      'access-code': { type: 'string', multiple: true },
      'league-name': { type: 'string', multiple: true },
    },
  });
  const [id] = positionals;
  if (positionals.length > 1 || (id === undefined ? Object.keys(values).length : !/^[1-9]\d*$/.test(id)))
    throw new Refusal(usage);
  if (Number(id) > 2147483647) throw new Refusal('Copy not found');
  const codes = new Map<string, string>();
  for (const pair of values['access-code'] ?? []) {
    const split = pair.indexOf('=');
    const old = normalizeAccessCode(pair.slice(0, split));
    const next = normalizeAccessCode(pair.slice(split + 1));
    if (split < 1 || !old || codes.has(old) || next.length < ACCESS_CODE_MIN_LENGTH || next.length > 50)
      throw new Refusal(usage);
    codes.set(old, next);
  }
  const names = values['league-name'];
  if (names && (names.length !== 1 || !names[0].trim())) throw new Refusal(usage);

  const url = process.env.DATABASE_URL;
  if (!url) throw new Refusal('Set DATABASE_URL to the app_server connection');
  const client = postgres(url, { prepare: false, max: 1, max_pipeline: 1, onnotice: () => {} });
  try {
    if (!id) {
      const copies = await client`select id, deleted_at, kind, label from putting_league.deletion_copies order by id desc`;
      for (const row of copies) console.log(row.id, row.deleted_at.toISOString(), row.kind, row.label);
      return;
    }
    const report = await restore(drizzle(client) as unknown as Db, Number(id), {
      codes, leagueName: names?.[0].trim(), apply: values.apply,
    });
    console.log(values.apply ? 'Restored' : 'Dry run rolled back. Repeat with --apply to save.');
    console.log(report.join('\n'));
  } finally {
    await client.end();
  }
}

main().catch(error => {
  // Driver messages and query parameters can contain the entire copy.
  const cause = error.cause ?? error;
  if (error instanceof Refusal) console.error(error.message);
  else if (cause.code?.startsWith('ERR_PARSE_ARGS')) console.error(usage);
  else if (/^(E[A-Z]+|CONNECTION_|CONNECT_TIMEOUT|08|28|3D000|57P03)/.test(cause.code))
    console.error('Could not connect to the database', cause.code);
  else console.error('Restore failed', cause.code, cause.constraint_name ?? '');
  process.exitCode = 1;
});
