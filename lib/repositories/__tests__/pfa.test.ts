import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/pg-proxy';
import type { Executor } from '@/lib/db/tx';
import { getPfaScoresBulk } from '../event-player-repository.db';

// Execute the repository's aggregate in memory so the unit suite exercises the SQL predicate.
it('includes recent own frames and verified visitors within one foot, summing putts without bonuses', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      attach ':memory:' as putting_league;
      create table putting_league.leagues(id, history_verified);
      create table putting_league.events(id, league_id);
      create table putting_league.event_players(id, player_id, event_id);
      create table putting_league.frame_results(id, event_player_id, recorded_at, putt_distance_ft, putts_made);
      insert into leagues values ('own', 0), ('trusted', 1), ('other', 0);
      insert into events values (1, 'own'), (2, 'trusted'), (3, 'other');
      insert into event_players values (1, 'p', 1), (2, 'p', 2), (3, 'p', 3);
      insert into frame_results values
        (1, 1, '2025-01-01T00:00:00.000Z', 15, 3),
        (2, 1, '2024-12-31T23:59:59.999Z', 20, 0),
        (3, 2, '2026-01-01', 19, 2), (4, 2, '2026-01-01', 21, 1),
        (5, 2, '2026-01-01', 21.01, 0), (6, 3, '2026-01-01', 20, 0);
    `);
    const ex = drizzle(async (query, params) => ({
      rows: db.prepare(query.replace(/\$\d+/g, '?')).all(...params).map(row => Object.values(row)),
    })) as unknown as Executor;
    const result = await getPfaScoresBulk(ex, ['p'], new Date('2025-01-01'), { leagueId: 'own', puttDistanceFt: 20 });
    expect(result.get('p')).toEqual({ totalPutts: 6, frameCount: 3 });
  } finally {
    db.close();
  }
});
