# Multi-league records

16 December 2026 · Follows [identity-and-satellite-review.md](identity-and-satellite-review.md) §2

## Goal

One person keeps one player record (one player number) in every league. What affects
competition becomes **per league**, and the scores leagues share are **comparable by
construction**, so a player's record carries over between leagues that play under the same
conditions. No league-to-league relationships to manage: with 50 leagues there are 50
decisions (is this league's history trusted?), not 2,450.

## Today

| Record | Scope | Problem |
|---|---|---|
| `public.players` (number, name, nickname) | Global | None. Stays global. |
| Entries, scores, payments, placements | Per event | None |
| Handicap zones (`player_zone_periods` / `player_zone_evaluations`) | Per league | None |
| PFA (`getPfaScoresBulk`, `lib/repositories/event-player-repository.db.ts`) | **Every frame in every league**, last 18 months, points per frame | Another league's practice nights, shorter distances or bonus setting change pools here |
| `putting_league.player_profiles.default_pool` | **One A/B per player** | A satellite director's choice overwrites yours |
| Player page stats (`perFrameAverage`) | Points per frame over every league | Mixes bonus settings and distances |

Every frame already stores `putts_made` and `putt_distance_ft` (the player's actual
distance, so handicap zones are included).

## Decisions

1. **PFA becomes putts made per frame (0–3).** Points depend on the event's bonus setting;
   putts do not. The name stays "PFA (per frame average)"; help text says "putts made per
   frame". Imported points-only events (`putt_counts_reliable = false`) still count: their
   `putts_made` values were derived from points and only differ on bonus frames, where 3
   putts were stored as 3. Stored `event_players.pfa_score` on past events is not
   recomputed; old events keep the points-based number they were seeded with.
2. **Which frames count for a player's PFA**, given the destination event *E* in league *L*
   (last 18 months, as today):
   - every frame from events in *L* (any status, any distance — preserves today's behavior
     for a league's own history, including a second chance using its live parent), plus
   - frames from events in **verified** leagues other than *L* whose `putt_distance_ft` is
     within **±1.0 ft** of *E*'s `putt_distance_ft`.
   Frames from unverified leagues never count outside their own league.
3. **League verification is one switch per league**: `leagues.history_verified boolean NOT
   NULL DEFAULT false`. Only a site admin changes it, with a reason, recorded in
   `site_admin_audit`. All existing leagues start unverified; your own league is
   unaffected because a league's own frames always count. Verification never follows from
   payment or plan.
4. **Default pool becomes per league**: new table
   `putting_league.league_player_settings(league_id, player_id, default_pool, updated_at)`,
   primary key `(league_id, player_id)`, FKs cascade on league/player delete.
   - Backfill: for every `player_profiles` row with a `default_pool`, one row per league the
     player has an `event_players` row in; a player with a default pool and no entries gets a
     row in every league that exists at migration time.
   - All reads use the setting for the event's league; missing → `'B'` (as today).
   - `player_profiles.default_pool` is no longer read or written. The column stays (rollback
     safety); drop it in a later migration.
   - Writing: creating a player with a default pool now requires the event it is being added
     to (`event_id`); the service authorizes event admin and writes the setting for that
     event's league in the same transaction as the player.
5. **Player page stats** (decision for the "career stats" question):
   - Counts (events, wins/losses, placements, perfect matches) stay combined.
   - **Make % by distance** is the cross-league headline: putts made / attempts grouped by
     whole-foot distance (`round(putt_distance_ft)`), reliable events only
     (`putt_counts_reliable = true`), all leagues. Show distances with ≥ 30 attempts.
   - **Per frame average (points) is shown per league**, with events, wins and losses per
     league. The combined PFA tile is shown only when the player has played in one league.
   - Default pool on the player header: one badge per league that has a setting (league
     name + badge), instead of the single global badge.
6. Pool assignment, team composition, bye fills, substitutions and second chances all call
   the same `computePfaScores`, so the rule applies everywhere at once. No past bracket,
   seed or pool is rewritten.

## Contracts

```ts
// lib/services/event-player/event-player-service.ts
export async function computePfaScores(
  ex: Executor,
  playerIds: string[],
  context: { leagueId: string; puttDistanceFt: number },
): Promise<Map<string, { score: number; scoringMethod: 'pfa' | 'default' }>>;

// lib/types/player-statistics.ts (additions)
export interface PlayerLeagueStatistics {
  leagueId: string;
  leagueName: string;
  eventsPlayed: number;
  totalWins: number;
  totalLosses: number;
  perFrameAverage: number | null;   // points per frame, this league only
  defaultPool: 'A' | 'B' | null;    // league_player_settings for this league
}
export interface PlayerMakeRateByDistance {
  distanceFt: number;               // whole feet
  puttsMade: number;
  puttsAttempted: number;           // frames × 3
}
// PlayerProfile gains:
//   leagues: PlayerLeagueStatistics[]            (most events first)
//   makeRateByDistance: PlayerMakeRateByDistance[] (ascending distance, ≥ 30 attempts)
// Player.default_pool is removed from the public profile response.

// lib/types/site-admin.ts
// SiteLeagueRow gains: historyVerified: boolean
// New: siteLeagueVerificationSchema = z.strictObject({ historyVerified: z.boolean(), reason })
// PUT /api/site-admin/leagues/[leagueId]/verification  body: { historyVerified, reason }
//   → 200 { success: true, league: SiteLeagueRow }; site admin (aal2) only; audit action
//   'verify_league_history' | 'unverify_league_history', changed_fields ['history_verified'].

// POST /api/players body gains optional event_id (uuid). default_pool without event_id → 400.
```

## Work split

| Stream | Owner | Files |
|---|---|---|
| A. Data and services | Codex | `supabase/migrations/202612170000000_multi_league_records.sql`, matching rollback in `supabase/rollbacks/`, `supabase/tests/*.sql`, `lib/db/schema.ts`, `lib/repositories/**`, `lib/services/**`, `app/api/**`, `lib/types/**`, `integration/**`, service/route tests, `docs/architecture.md` |
| B. Interface | Claude | `app/player/[playerNumber]/components/**`, `app/admin/site/components/**`, `app/admin/event/[eventId]/components/**`, `components/**` and their `__tests__` |

B codes against the contracts above; A lands the types first.

## Migration notes

- `site_admin_audit`'s action check constraint must allow the two new actions (with
  `actor_id` required, `target_id` null, `subject_id` = league id or as the existing
  league actions do).
- `league_player_settings`: RLS enabled, no grants to `anon`/`authenticated` (server-only,
  like `player_profiles` reads go through the server). Index on `player_id`.
- No new plpgsql business functions.

## Verification

- Unit: the frame-eligibility rule (own league any distance; verified other league within
  ±1 ft; unverified other league excluded; 18-month window), putts-not-points scoring,
  per-league default pool reads with `'B'` fallback, default pool write needs event admin.
- Integration (`npm run test:int`): same player in league A (verified) and B (unverified)
  — B's frames never move A's pools; A's frames at matching distance help B; a 15 ft frame
  in A does not count for a 20 ft event in B; second chance still uses live parent frames;
  backfill produces the expected `league_player_settings` rows; rollback restores.
- Playwright on `localhost:3100`: site admin verifies a league (immediately and after
  reload, audit row shown); event admin adds a new player with default pool A in league B
  and the pool preview uses it while league A is unaffected; player page shows per-league
  rows, make % by distance and per-league default pools.
- Before switching in production: compare pool suggestions from the old and new PFA on
  your league's next event preview. Expect the same pools except near ties decided by
  bonus points.

## Not in this change

Editing a player's default pool after creation, league history import, self-service
league verification requests, merging duplicate players.

## Player page layout (tabbed)

Old per-league rows piled up at the top of the player page. The page becomes a tabbed
profile (mockup: board "C · Tabbed profile" in the player stats canvas artifact).

**Season = league.** Organizers start a new league each season; no season field.
A league is *current* for a player when the player has a non-completed event in it, or a
completed event in it within the last `CURRENT_LEAGUE_DAYS = 120` days. The headline uses
the current league with the newest event (ties: name); when the player has more than one
current league, a small league picker next to the headline switches between them.
No current league: the headline shows career figures only.

**Contract** (`lib/types/player-statistics.ts`), added to `PlayerLeagueStatistics`:

```ts
firstEventDate: string | null;      // completed events only, YYYY-MM-DD
latestEventDate: string | null;
isCurrent: boolean;                 // rule above, using today's date in the service
perfectMatches: number;
firstPlaceFinishes: number;
topThreeFinishes: number;
makeRateByDistance: PlayerMakeRateByDistance[];  // this league only, reliable counts, >= 30 putts
```

`leagues` is sorted newest first by `latestEventDate` (current leagues first, then by
latest event, then name). Career `makeRateByDistance` and `statistics` are unchanged.

**Layout**
- Header: name, number, per-league default pool badges (as today), live badge when playing.
- Headline strip (current league): Win %, points per frame, events, and the make % at
  the event's main distance if it has >= 30 putts; each with the career figure underneath.
- Tabs: **Overview** (current-league tiles with career subtext, recent events, ongoing
  event card, make % by distance: career bar per distance with a tick for the current
  league when it has >= 30 putts there, else "This season: under 30 putts"; card hidden
  when no distance qualifies), **Seasons** (one row per played league, newest first:
  dates, events, W–L, points per frame, default pool, 1st, top 3; career total row),
  **Events** (full history with league filter chips). Handicap card stays on Overview.
- Tab state in the URL (`?tab=seasons`, `?league=<id>`) so reloads and links keep it.
- 375px: headline 2×2, tabs scroll horizontally.
