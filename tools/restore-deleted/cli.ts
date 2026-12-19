import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { Db } from '@/lib/db/tx';
import { ACCESS_CODE_MIN_LENGTH, normalizeAccessCode } from '@/lib/utils/access-code';
import { restoreCopyTx } from '@/lib/services/site-admin/restore';
import { BadRequestError, ConflictError, InternalError, NotFoundError } from '@/lib/errors';
import type { RestoreConflict } from '@/lib/types/deletion-copy';

function describe(problem: RestoreConflict) {
  switch (problem.kind) {
    case 'access_code_taken': return `${problem.label}: access code taken. Use --access-code ${problem.eventId}=NEW`;
    case 'league_name_taken': return 'League name and city taken. Use --league-name "New name"';
    case 'league_missing':
    case 'main_event_missing':
      return `Restore ${problem.kind === 'league_missing' ? 'league' : 'main event'} first (${
        problem.copy ? `copy #${problem.copy.id} ${problem.copy.label}` : 'no copy exists'})`;
    case 'second_chance_replaced': return 'Delete the replacement second chance first';
    case 'players_missing': return `Missing players: ${problem.playerIds.join(', ')}`;
    case 'incompatible': return problem.detail;
  }
}

const usage = 'npm run restore:deleted -- [ID [--access-code EVENT_ID=new]... [--league-name "New name"] [--apply]]';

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
    throw new BadRequestError(usage);
  if (Number(id) > 2147483647) throw new BadRequestError('Copy not found');
  const codes = new Map<string, string>();
  for (const pair of values['access-code'] ?? []) {
    const split = pair.indexOf('=');
    const eventId = pair.slice(0, split).trim().toLowerCase();
    const next = normalizeAccessCode(pair.slice(split + 1));
    if (split < 1 || !eventId || codes.has(eventId) || next.length < ACCESS_CODE_MIN_LENGTH || next.length > 50)
      throw new BadRequestError(usage);
    codes.set(eventId, next);
  }
  const names = values['league-name'];
  if (names && (names.length !== 1 || !names[0].trim())) throw new BadRequestError(usage);

  const url = process.env.DATABASE_URL;
  if (!url) throw new BadRequestError('Set DATABASE_URL to the app_server connection');
  const client = postgres(url, { prepare: false, max: 1, max_pipeline: 1, onnotice: () => {} });
  try {
    if (!id) {
      const copies = await client`select id, deleted_at, kind, label from putting_league.deletion_copies order by id desc`;
      for (const row of copies) console.log(row.id, row.deleted_at.toISOString(), row.kind, row.label);
      return;
    }
    const db = drizzle(client) as unknown as Db;
    const rollback = new Error();
    let report: string[] = [];
    try {
      await db.transaction(async tx => {
        const result = await restoreCopyTx(tx, Number(id), {
          accessCodes: Object.fromEntries(codes), leagueName: names?.[0].trim(),
        });
        report = result.report;
        if (!values.apply) throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
    console.log(values.apply ? 'Restored' : 'Dry run rolled back. Repeat with --apply to save.');
    console.log(report.join('\n'));
  } finally {
    await client.end();
  }
}

main().catch(error => {
  // Driver messages and query parameters can contain the entire copy.
  const cause = error.cause ?? error;
  if (error instanceof ConflictError && Array.isArray(error.details)) console.error(error.details.map(describe).join('\n'));
  else if (error instanceof ConflictError || error instanceof BadRequestError || error instanceof NotFoundError ||
      error instanceof InternalError) console.error(error.message);
  else if (cause.code?.startsWith('ERR_PARSE_ARGS')) console.error(usage);
  else if (/^(E[A-Z]+|CONNECTION_|CONNECT_TIMEOUT|08|28|3D000|57P03)/.test(cause.code))
    console.error('Could not connect to the database', cause.code);
  else console.error('Restore failed', cause.code, cause.constraint_name ?? '');
  process.exitCode = 1;
});
